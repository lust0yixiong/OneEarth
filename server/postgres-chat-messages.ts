import {checkAdvanceProof,checkLegacyBranch,readableLinearHead,recordAdvanceAdmission,type AdvanceProof} from "./research-advance";
import {AgUiInputError} from "./ag-ui-input";
import {assertRuntimeFreshAdmissionOpen} from "./runtime-fresh-admission";
import {accountsEnabled,bindAccountTask} from "./account-ownership";
import {admitLegacyExecutorBudget,type LegacyExecutorBudgetBinding} from "./runtime-action-legacy-continuation";
import {admitRuntimeActionSession,runtimeActionCheckpointKind} from "./runtime-action-session";
import {executorAuthoritySchema,admitExecutorAuthority,readExecutorAuthority,type ExecutorRunAuthority} from "./executor-run-authority";
import {assertWorkspaceResearchBinding,lockWorkspaceResearchState,WorkspaceResearchConflict} from "./workspace-research-state";
import type {WorkspaceResearchReference} from "../src/domain/workspace-research-state";
import {newWorkspaceEffect,retainedWorkspaceEffectResult,saveWorkspaceEffect} from "./postgres-workspace-effects";
import type {WorkspaceEffectCommand} from "../src/domain/workspace-action-effect";
import {readAgUiWorkspaceRecord,pendingAgUiWorkspaceCalls,bindAgUiWorkspaceReplies,agUiWorkspaceResults,type AgUiWorkspaceReply} from "./postgres-ag-ui-workspace";
import {readResumeParent,readAgUiInterrupt,pendingAgUiInterrupt,readAgUiOperationInterrupt} from "./postgres-ag-ui-interrupt";
import {agUiSchema,admitAgUi,appendAgUiText,finishAgUi,projectAgUiProgress,projectAgUiResearchProgress,projectAgUiSummary,type AgUiAdmission} from "./ag-ui-persistence";
import {readResearchDelivery} from "./runtime-research-context";
import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {RuntimeStepState} from "./runtime-step";
import type {OneEarthOperationReply} from "../src/domain/native-ag-ui";
import type {Pool, PoolClient} from "pg";
import {TaskConflict, taskIdPattern, type Payload, type Task} from "./task-store";
import {validClarificationAnswer} from "../src/domain/clarification";
import type {BrowserWorkspaceReceipt, WorkspaceReceipt, WorkspaceRecoveryInput, WorkspaceRecoveryAdvice} from "../src/domain/turn-context";
import type {DiscoveryResponse} from "../src/domain/types";
import {workspaceObservationTarget} from "../src/domain/workspace-published-layer";
import type {WorkspaceDiscoveryArchiveBinding} from "./workspace-discovery-archive";
import {readWorkspaceDiscoveryResult,type WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {executorLoopCheckpointKind,readExecutorLoopHandoff,type ExecutorLoopHandoff} from "./executor-loop-contract";
import {runtimeOperationTransactions} from "./runtime-operations";
import {runtimeTurnFingerprint,type RuntimeTurnInput} from "./runtime-turn-handoff";

const sameReceiptIdentity = (id:string,body:RuntimeTurnInput,result:DiscoveryResponse|undefined,input:Pick<BrowserWorkspaceReceipt,"effectId"|"conversationId"|"turnId">) =>
  input.conversationId===body.conversationId&&input.turnId===body.turnId&&result?.workspaceEffect?.state==="proposed"&&
  input.effectId===result.workspaceEffect.effectId&&input.effectId==="workspace:"+id;

function sameRecoveryWorkspace(body:RuntimeTurnInput, current:WorkspaceRecoveryInput, now:number) {
  const original=body.context.workspaceView,previous=body.context.browserTurnFrame;
  const {workspaceView:latest,browserTurnFrame:frame}=current;
  if(!original||!previous?.capturedAt||frame.capturedAt<previous.capturedAt||frame.capturedAt<now-30000||frame.capturedAt>now+5000)return false;
  const view=(value:typeof original)=>{
    const {display:_display,activeLayer,...rest}=value;
    if(!activeLayer)return rest;
    const {display:_layerDisplay,...layer}=activeLayer;
    return {...rest,activeLayer:layer};
  };
  const globe=(value:typeof previous.globe)=>value?{focusId:value.focusId,
    layers:value.layers.map(({presentation:_presentation,...layer})=>layer)}:undefined;
  return isDeepStrictEqual(view(original),view(latest))&&isDeepStrictEqual(globe(previous.globe),globe(frame.globe));
}

function workspaceReceiptView(receipt:WorkspaceReceipt|undefined) {
  if(receipt?.recovery?.state==="running"&&Date.now()-receipt.recovery.observedAt>40000)
    return {...receipt,recovery:{...receipt.recovery,state:"failed" as const}};
  return receipt;
}


type ChatStatus = "planning" | "handed_off" | "complete" | "failed" | "cancelled";
type ChatRow = Omit<Task, "status"> & {status: ChatStatus};
export type DiscoveryChatAdmission =
  | {kind:"operation";admit:(db:PoolClient)=>Promise<{operationId:string}>}
  | {kind:"reference";result:DiscoveryResponse};
type Transaction = <T>(work: (client: PoolClient) => Promise<T>) => Promise<T>;
type Queue = (db: PoolClient, id: string, body: unknown, checkpoint?: Payload, options?: {
  created: number; handoff: true;workspaceEffectExpires?:number;
}) => Promise<Task>;

// All runtime stores share the startup migration lock. Seed only on creation:
// an existing table without its singleton must never repair itself to compat.
export const chatSchema = `
  DO $policy$
  BEGIN
    IF to_regclass('runtime_advance_policy') IS NULL THEN
      CREATE TABLE runtime_advance_policy (
        singleton boolean PRIMARY KEY CHECK(singleton), enforced boolean NOT NULL
      );
      INSERT INTO runtime_advance_policy(singleton,enforced) VALUES(true,false);
    END IF;
  END $policy$;

  CREATE TABLE IF NOT EXISTS runtime_chat_messages (
    id uuid PRIMARY KEY, body text NOT NULL, fingerprint text NOT NULL,
    status text NOT NULL CHECK(status IN ('planning','handed_off','complete','failed','cancelled')),
    created bigint NOT NULL, updated bigint NOT NULL, terminal jsonb, handoff jsonb
  );
  CREATE INDEX IF NOT EXISTS runtime_chat_planning ON runtime_chat_messages(id) WHERE status='planning';
  CREATE TABLE IF NOT EXISTS runtime_chat_events (
    seq bigint PRIMARY KEY DEFAULT nextval(pg_get_serial_sequence('runtime_events','seq')),
    id uuid NOT NULL REFERENCES runtime_chat_messages(id), at bigint NOT NULL, payload jsonb NOT NULL
  );
  CREATE INDEX IF NOT EXISTS runtime_chat_events_replay ON runtime_chat_events(id,seq);
  CREATE TABLE IF NOT EXISTS runtime_clarification_answers (
    parent_task_id uuid PRIMARY KEY,
    answer_id uuid NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS runtime_workspace_receipts (
    task_id uuid PRIMARY KEY REFERENCES runtime_chat_messages(id),
    receipt jsonb NOT NULL
  );
` + agUiSchema + executorAuthoritySchema;

// A compatible writer holds the shared row lock through its original commit.
// The sole transition only needs this row, never a task or account lock.
export async function readAdvanceEnforcement(db: Pool | PoolClient, lock: "read" | "share" | "update") {
  const suffix=lock==="share"?" FOR SHARE":lock==="update"?" FOR UPDATE":"";
  const {rows}=await db.query<{singleton:boolean;enforced:boolean}>(
    "SELECT singleton,enforced FROM runtime_advance_policy"+suffix);
  if(rows.length!==1 || rows[0].singleton!==true || typeof rows[0].enforced!=="boolean")
    throw Error("无法核对原库推进策略。");
  return rows[0].enforced;
}

export const submissionFingerprint = (raw: string) => createHash("sha256").update(raw).digest("hex");

/** Serializes legacy task acceptance and Chat acceptance for the same ID. */
export async function lockRuntimeSubmission(db: PoolClient, id: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended(($1::uuid)::text,7142530))", [id]);
}

/** Called only for first admission, in the same transaction as the receipt. */
export async function claimClarificationAnswer(db:PoolClient, id:string, input:unknown) {
  const body=input as {clarificationAnswer?:unknown;clarificationReply?:unknown} | null;
  const legacy=body?.clarificationAnswer===undefined;
  const answer=legacy?body?.clarificationReply:body?.clarificationAnswer;
  if(answer===undefined)return;
  const parent=(answer as {parentTaskId?:unknown}|null)?.parentTaskId;
  if(typeof parent!=="string"||!taskIdPattern.test(parent)||
    (!legacy&&!validClarificationAnswer(answer))||parent.toLowerCase()===id.toLowerCase()){
    throw new TaskConflict("本轮补充与原追问编号不一致。");
  }
  if((await db.query("SELECT 1 FROM runtime_agui_interrupts WHERE id=$1 AND operation_id IS NOT NULL",[parent])).rowCount)
    throw new TaskConflict("这条追问需要原操作和步骤编号。");
  const claim=await db.query(`INSERT INTO runtime_clarification_answers(parent_task_id,answer_id)
    VALUES($1,$2) ON CONFLICT(parent_task_id) DO NOTHING`,[parent,id]);
  if(!claim.rowCount)throw new TaskConflict("这条追问已有一份提交，请查看原答复的进度。");
}

function view(row: ChatRow): Task {
  return {...row, status: row.status === "planning" ? "running" : row.status === "handed_off" ? "queued" : row.status,
    created: Number(row.created), updated: Number(row.updated)};
}

export function postgresChatMessages(pool: Pool, transaction: Transaction, queue: Queue,
  advanceMode: "compat" | "enforce" = "compat") {
  // One policy per Chat instance. Neither a request nor an empty head selects
  // compatibility. A resume still has to claim the saved card in admitAgUi.
  const requiresProof=(db:Pool|PoolClient,lock:"read"|"share")=>
    advanceMode==="enforce" && accountsEnabled() || readAdvanceEnforcement(db,lock);
  async function checkLegacyAdmission(db: Pool | PoolClient, thread: string, card?: string, tools?: string[], locked=false) {
    await checkLegacyBranch(db,thread,card,tools);
    if(!card && (locked || await requiresProof(db,"read")))
      throw new AgUiInputError("请刷新当前会话后重新提交。",409,"ADVANCE_REFRESH_REQUIRED");
  }
  let owner: PoolClient | undefined;
  let readyOwner: PoolClient | undefined;
  const recovering=new Set<string>();
  const columns = "id,body,fingerprint,status,created,updated";
  async function write(db: PoolClient, id: string, payload: Payload, now: number) {
    const saved=await db.query<{seq:string}>("INSERT INTO runtime_chat_events(id,at,payload) VALUES ($1,$2,$3) RETURNING seq", [id, now, payload]);
    await projectAgUiProgress(db,id,payload);
    await projectAgUiResearchProgress(db,id,payload);
    await projectAgUiSummary(db,id,payload,saved.rows[0].seq);
  }
  async function handoffWorkspaceDiscoveryInTransaction(db: PoolClient, id: string, operationId: string, now: number,
    executorLoop?:ExecutorLoopHandoff["executorLoop"]) {
    const updated = await db.query(`
      UPDATE runtime_chat_messages m SET status='handed_off',handoff=$3,updated=$4
      FROM runtime_operation_runs b
      WHERE m.id=$1 AND m.status='planning' AND b.run_id=m.id AND b.operation_id=$2`,
      [id,operationId,{kind:"workspace-discovery",operationId,...(executorLoop?{executorLoop}:{})},now]);
    if (!updated.rowCount) throw new TaskConflict("原会话运行无法交接发现操作。");
    await write(db,id,{chatPhase:"research",runtimePhase:{phase:"queued"}},now);
  }
  async function handoffExecutorCycleInTransaction(db:PoolClient,id:string,handoff:ExecutorLoopHandoff,now:number){
    if(handoff.cycleId===undefined)throw new TaskConflict("执行器调用阶段缺失。");
    const {rows:[original]}=await db.query<{body:string;created:string}>(`UPDATE runtime_chat_messages SET status='handed_off',handoff=$2,updated=$3
      WHERE id=$1 AND status IN ('planning','handed_off') RETURNING body,created`,[id,handoff,now]);
    if(!original)throw new TaskConflict("原会话运行无法交接执行器操作。");
    if(handoff.cycleId===0)await queue(db,id,JSON.parse(original.body),{
      kind:executorLoopCheckpointKind,cycleId:0,operationId:handoff.operationId,
    },{created:Number(original.created),handoff:true});
  }
  async function queueExecutorLoopResumeInTransaction(db:PoolClient,id:string,status:"complete"|"failed"|"cancelled",
    result?:WorkspaceDiscoveryResult,operationId?:string):Promise<true|undefined> {
    if(status==="cancelled")return;
    const {rows:[message]}=await db.query<{body:string;created:string;status:ChatStatus;handoff:Payload|null;
      thread_id:string|null;turn_id:string|null;terminal:boolean|null}>(`
      SELECT m.body,m.created,m.status,m.handoff,a.thread_id,a.turn_id,a.terminal
      FROM runtime_chat_messages m LEFT JOIN runtime_agui_runs a ON a.id=m.id
      WHERE m.id=$1 FOR UPDATE OF m`,[id]);
    if(!message?.handoff||!Object.hasOwn(message.handoff,"executorLoop"))return;
    if(Number.isSafeInteger(message.handoff.cycleId)){
      // Each operation owns its receipt. The run task already holds a durable
      // polling checkpoint; a receipt never overwrites another cycle's lease.
      const all=await runtimeOperationTransactions.listForRunInTransaction(db,id);
      const candidates=all.filter(op=>op.input.executorCycle!==undefined&&op.status===status&&
        (operationId?op.operationId===operationId:result?op.operationId===result.batchId:true));
      const candidate=candidates[0];
      if(candidates.length!==1||!candidate||candidate.currentStepId||candidate.runId!==id||candidate.activeRunId!==id)
        throw Error("执行器续接缺少原操作回执。");
      const saved=readWorkspaceDiscoveryResult(candidate.result?.result),submitted=readWorkspaceDiscoveryResult(result);
      const [step]=await runtimeOperationTransactions.stepsInTransaction(db,candidate.operationId);
      if(!step||step.kind!=="service"||step.request.callId!==candidate.input.executorCallId||
        (candidate.result?.result!==undefined&&!saved)||(result!==undefined&&!submitted)||!isDeepStrictEqual(saved,submitted)||
        saved&&(saved.batchId!==candidate.operationId||saved.query!==candidate.input.query)||
        step.receipt&&(step.receipt.receiptId!==step.requestId||step.receipt.payload.batchId!==saved?.batchId)||
        status==="complete"&&(!saved||step.state!=="received"||step.receipt?.late!==false))throw Error("执行器原回执结果不一致。");
      const {rows:[transition]}=await db.query<{finished_here:boolean;received_here:boolean}>(`SELECT
        t.xmin::text=mod(txid_current(),4294967296)::text AS finished_here,
        s.xmin::text=mod(txid_current(),4294967296)::text AS received_here
        FROM runtime_tasks t JOIN runtime_operation_steps s ON s.operation_id=t.id
        WHERE t.id=$1 AND s.step_id=$2`,[candidate.operationId,step.stepId]);
      if(!transition?.finished_here||step.receipt&&!transition.received_here)
        throw Error("执行器续接必须与原发现回执同事务保存。");
      // A detached operation may finish after Chat has delivered or cancelled.
      // Its original receipt is saved, and it never opens a new Chat ending.
      if(message.terminal!==false&&candidate.input.executorCompletion!=="independent"){
        const run=await db.query("SELECT status FROM runtime_tasks WHERE id=$1",[id]);
        if(!run.rows[0]||!["complete","failed","cancelled"].includes(run.rows[0].status))throw Error("执行器原轮终态不一致。");
      }
      return true;
    }
    const handoff=readExecutorLoopHandoff(message.handoff);
    const body=JSON.parse(message.body) as RuntimeTurnInput;
    const operation=await runtimeOperationTransactions.readForRunInTransaction(db,id);
    if(!handoff||message.status!=="handed_off"||body.conversationId!==message.thread_id||body.turnId!==message.turn_id||
      body.config.executor!==handoff.executorLoop.adapter.kind||operation?.kind!=="discover-materials"||
      operation.operationId!==handoff.operationId||operation.runId!==id||operation.activeRunId!==id||
      operation.conversationId!==body.conversationId||operation.turnId!==body.turnId||operation.activeTurnId!==body.turnId||
      operation.input.executorCallId!==handoff.executorLoop.callId||operation.status!==status||operation.currentStepId)
      throw Error("执行器续接与原会话或发现操作不一致。");

    const saved=readWorkspaceDiscoveryResult(operation.result?.result);
    const submitted=readWorkspaceDiscoveryResult(result);
    const [step]=await runtimeOperationTransactions.stepsInTransaction(db,operation.operationId);
    if(!step||step.kind!=="service"||step.request.callId!==handoff.executorLoop.callId||
      (operation.result?.result!==undefined&&!saved)||(result!==undefined&&!submitted)||!isDeepStrictEqual(saved,submitted)||
      (saved&&(saved.batchId!==operation.operationId||saved.query!==operation.input.query))||
      (step.receipt&&(step.receipt.receiptId!==step.requestId||step.receipt.payload.batchId!==saved?.batchId))||
      (status==="complete"&&(!saved||step.state!=="received"||step.receipt?.late!==false)))
      throw Error("执行器续接缺少原操作已保存的结果或回执。");

    const checkpoint={kind:executorLoopCheckpointKind,operationId:operation.operationId};
    const {rows:[queued]}=await db.query<{task_type:string;body:string;checkpoint:unknown}>(`
      SELECT t.task_type,t.body,s.checkpoint FROM runtime_tasks t LEFT JOIN runtime_steps s ON s.id=t.id WHERE t.id=$1`,[id]);
    if(queued){
      if(queued.task_type!=="run"||!isDeepStrictEqual(JSON.parse(queued.body),body)||!isDeepStrictEqual(queued.checkpoint,checkpoint))
        throw Error("原会话运行已存在不同的续接检查点。");
      return true;
    }
    // The first queue insertion is part of the original operation commit.
    // Success cannot come from a previously written or unverified service receipt.
    const {rows:[transition]}=await db.query<{finished_here:boolean;received_here:boolean}>(`
      SELECT t.xmin::text=mod(txid_current(),4294967296)::text AS finished_here,
        s.xmin::text=mod(txid_current(),4294967296)::text AS received_here
      FROM runtime_tasks t JOIN runtime_operation_steps s ON s.operation_id=t.id
      WHERE t.id=$1 AND s.step_id=$2`,[operation.operationId,step.stepId]);
    if(message.terminal!==false||!transition?.finished_here||step.receipt&&!transition.received_here)
      throw Error("执行器续接必须与原发现操作终态及已有回执同事务保存。");
    await queue(db,id,body,checkpoint,{created:Number(message.created),handoff:true});
    return true;
  }
  async function find(db: Pool | PoolClient, id: string) {
    return (await db.query<ChatRow>(`SELECT ${columns} FROM runtime_chat_messages WHERE id=$1`, [id])).rows[0];
  }
  async function finish(db: PoolClient, id: string, status: "complete" | "failed" | "cancelled", payload: Payload) {
    const now = Date.now();
    const updated = await db.query("UPDATE runtime_chat_messages SET status=$2,terminal=$3,updated=$4 WHERE id=$1 AND status='planning'",
      [id, status, payload, now]);
    if (!updated.rowCount) return false;
    await finishAgUi(db,id,status,payload);
    await write(db, id, payload, now);
    return true;
  }
  async function getReceipt(db:Pool|PoolClient,id:string) {
    return (await db.query<{receipt:WorkspaceReceipt}>("SELECT receipt FROM runtime_workspace_receipts WHERE task_id=$1",[id])).rows[0]?.receipt;
  }
  async function lockWorkspaceReply(db:PoolClient,id:string) {
    const {rows:[saved]}=await db.query<{body:string;terminal:Payload}>(
      "SELECT body,terminal FROM runtime_chat_messages WHERE id=$1 AND status='complete' FOR UPDATE",[id]);
    if(saved)return {body:JSON.parse(saved.body) as RuntimeTurnInput,result:saved.terminal?.result as DiscoveryResponse|undefined};
  }
  async function updateReceipt(db:PoolClient,id:string,receipt:WorkspaceReceipt) {
    await db.query("UPDATE runtime_workspace_receipts SET receipt=$2 WHERE task_id=$1",[id,receipt]);
    return receipt;
  }
  return {
    handoffWorkspaceDiscoveryInTransaction,handoffExecutorCycleInTransaction,queueExecutorLoopResumeInTransaction,
    async handoffRuntimeActionInTransaction(db:PoolClient,id:string,checkpoint:Payload,now:number){
      const message=(await db.query<{body:string;created:string;status:string}>("SELECT body,created,status FROM runtime_chat_messages WHERE id=$1 AND status IN ('planning','handed_off') FOR UPDATE",[id])).rows[0];
      if(!message)throw new TaskConflict("原动作运行已停止。");
      if(message.status==="planning")await queue(db,id,JSON.parse(message.body),checkpoint,{created:Number(message.created),handoff:true});
      await db.query("UPDATE runtime_chat_messages SET status='handed_off',handoff=$2,updated=$3 WHERE id=$1",[id,checkpoint,now]);
      return true;
    },
    async existing(db: PoolClient, id: string) { const row = await find(db, id); return row && view(row); },
    async get(id: string) { const row = await find(pool, id); return row && view(row); },
    async terminal(id: string) {
      return (await pool.query<{terminal: Payload | null}>("SELECT terminal FROM runtime_chat_messages WHERE id=$1", [id])).rows[0]?.terminal ?? undefined;
    },
    // Reference-only Chat turns have no execution link. Their immutable
    // terminal projection retains the selected original operation ID.
    async workspaceDiscoveryArchive(id:string):Promise<WorkspaceDiscoveryArchiveBinding|undefined> {
      if(await readExecutorAuthority(pool,id))return {executorRunId:id};
      const {rows:[message]}=await pool.query<{handoff:Payload|null;terminal:Payload|null}>("SELECT handoff,terminal FROM runtime_chat_messages WHERE id=$1",[id]);
      const all=(await runtimeOperationTransactions.listForRunInTransaction(pool as unknown as PoolClient,id))
        .filter(op=>op.kind==="discover-materials");
      if(all.length){
        const operationIds=all.sort((a,b)=>Number(a.input.executorCycle??0)-Number(b.input.executorCycle??0)||
          Number(a.input.executorCallOrder??0)-Number(b.input.executorCallOrder??0)||a.operationId.localeCompare(b.operationId)).map(op=>op.operationId);
        const result=message?.terminal?.result as {workspaceDiscovery?:{operationId?:string};workspaceDiscoveries?:{operationId?:string}[]}|undefined;
        const recorded=[...(result?.workspaceDiscovery?[result.workspaceDiscovery]:[]),...(result?.workspaceDiscoveries??[])];
        if(recorded.some(ref=>!ref.operationId||!operationIds.includes(ref.operationId)))return {};
        return {operationIds,...(operationIds.length===1?{operationId:operationIds[0]}:{})};
      }
      const result=message?.terminal?.result as {workspaceDiscovery?:{operationId?:string};workspaceDiscoveries?:unknown}|undefined;
      if(message?.handoff?.kind==="workspace-discovery"||result?.workspaceDiscoveries!==undefined)return {};
      return result?.workspaceDiscovery?{operationId:result.workspaceDiscovery.operationId}:undefined;
    },
    async workspaceReceipt(id:string) {
      return workspaceReceiptView(await getReceipt(pool,id));
    },
    async recordWorkspaceReceipt(id:string,input:BrowserWorkspaceReceipt,nativeToolCallId?:string) {
      return transaction(async db=>{
        const saved=await lockWorkspaceReply(db,id);
        if(!saved||!sameReceiptIdentity(id,saved.body,saved.result,input))return;
        if(nativeToolCallId&&(await readAgUiWorkspaceRecord(db,id))?.call.id!==nativeToolCallId)return;
        const observation=input.observation,now=Date.now();
        if(input.flight){
          const center=saved.result?.camera?.center;
          if(saved.result?.flightCatalogue!==true||!center||input.flight.observedAt>now+10000)return;
          if(input.flight.state==="arrived"){
            const [lon,lat]=input.flight.ground.point;
            if(Math.abs((((lon-center[0]+180)%360+360)%360)-180)>.5||Math.abs(lat-center[1])>.5)return;
          }
        }else if(saved.result?.flightCatalogue===true&&input.state==="applied")return;
        if(observation){
          const target=workspaceObservationTarget(saved.result);
          if(!target||observation.datasetId!==target.datasetId||observation.valueId!==target.valueId||
             observation.publicationRevision!==target.publicationRevision||observation.observedAt>now+10000)return;
        }
        const prior=await getReceipt(db,id);
        if(prior){
          if(input.flight&&!isDeepStrictEqual(input.flight,prior.flight))
            throw new TaskConflict("本轮飞行已有一份不同结果的回执。");
          if(prior.state!==input.state||input.reason!==undefined&&prior.reason!==input.reason)
            throw new TaskConflict("本轮操作已有一份不同结果的回执。");
          if(!observation||prior.observation?.state===observation.state||
             observation.state==="loading"&&prior.observation)return workspaceReceiptView(prior);
          if(prior.observation&&prior.observation.state!=="loading")
            throw new TaskConflict("图层已经记录了最终显示结果。");
          if(prior.observation&&observation.observedAt<prior.observation.observedAt)return workspaceReceiptView(prior);
          return updateReceipt(db,id,{...prior,observation,observationReportedAt:now});
        }
        const receipt:WorkspaceReceipt={...input,taskId:id,reportedAt:now,...(observation?{observationReportedAt:now}:{})};
        await db.query("INSERT INTO runtime_workspace_receipts(task_id,receipt) VALUES($1,$2)",[id,receipt]);
        return receipt;
      });
    },
    async claimWorkspaceRecovery(id:string,input:WorkspaceRecoveryInput) {
      return transaction(async db=>{
        const saved=await lockWorkspaceReply(db,id);
        if(!saved?.result||!sameReceiptIdentity(id,saved.body,saved.result,input)||!workspaceObservationTarget(saved.result))return;
        const prior=await getReceipt(db,id),now=Date.now();
        if(prior?.state!=="failed"||prior.reason!=="publication-unverified")return;
        if(prior.recovery)return {receipt:workspaceReceiptView(prior)!};
        if(now-prior.reportedAt>30000||!sameRecoveryWorkspace(saved.body,input,now))return;
        const receipt=await updateReceipt(db,id,{...prior,recovery:{state:"running",observedAt:input.browserTurnFrame.capturedAt}});
        return {...saved,result:saved.result,receipt};
      });
    },
    async finishWorkspaceRecovery(id:string,advice?:WorkspaceRecoveryAdvice) {
      return transaction(async db=>{
        if(!await lockWorkspaceReply(db,id))return;
        const prior=await getReceipt(db,id);
        if(prior?.recovery?.state!=="running")return prior;
        return updateReceipt(db,id,{...prior,recovery:{observedAt:prior.recovery.observedAt,
          ...(advice?{state:"complete",...advice}:{state:"failed"})}});
      });
    },
    checkAdvance:(thread:string,proof:AdvanceProof,previous?:string,scope?:number,tools?:string[])=>checkAdvanceProof(pool,thread,proof,previous,scope,tools),
    checkLegacyBranch:(thread:string,card?:string,tools?:string[])=>checkLegacyAdmission(pool,thread,card,tools),
    async latestCompleted(conversationId: string) {
      if(accountsEnabled())return readableLinearHead(pool,conversationId);
      return (await pool.query<{id: string}>(`
        SELECT id FROM (
          SELECT id,created FROM runtime_chat_messages WHERE status='complete' AND body::jsonb->>'conversationId'=$1
          UNION ALL
          SELECT id,created FROM runtime_tasks WHERE task_type='run' AND status='complete' AND body::jsonb->>'conversationId'=$1
        ) AS conversation
        ORDER BY created DESC,id DESC LIMIT 1`, [conversationId])).rows[0]?.id;
    },
    ownsPlanningRecovery:(id:string)=>!!owner&&recovering.has(id),
    async acquire(recover?:(id:string,body:RuntimeTurnInput)=>Promise<boolean>) {
      const client = await pool.connect();
      try {
        if (!(await client.query("SELECT pg_try_advisory_lock(7142531) AS acquired")).rows[0].acquired)
          throw Error("同一运行时任务库已有 Chat 接收进程。");
        client.on("error", () => {
          console.error("OneEarth Chat lost its PostgreSQL ownership");
          process.exit(1);
        });
        owner = client;
        // Recovery may reconcile a saved decision, but must never dispatch the
        // original model call again. Only this API ownership window can use the
        // hash-only first-admission authority.
        const {rows}=await pool.query<{id:string;body:string}>(`SELECT id,body FROM runtime_chat_messages m WHERE status='planning'
          ${accountsEnabled()?"AND EXISTS(SELECT 1 FROM account_resource_owners o JOIN account_accounts a ON a.id=o.account_id WHERE o.kind='task' AND o.id=m.id AND a.enabled)":""}`);
        for(const {id,body} of rows){
          let retained=false;
          if(recover){
            recovering.add(id);
            try{retained=await recover(id,JSON.parse(body) as RuntimeTurnInput);}
            finally{recovering.delete(id);}
          }
          if(!retained)await transaction(db=>finish(db,id,"failed",{error:"服务重启中断了本轮消息。请按原编号查看记录，避免重复提交。",code:"chat_interrupted"}));
        }
        readyOwner=client;
      } catch (error) { owner=undefined; client.release(true); throw error; }
    },
    // Only the API requests this after assembly, on its original session.
    async persistAdvanceEnforcement() {
      const client=readyOwner;
      if(!client || client!==owner || advanceMode!=="enforce" || !accountsEnabled())
        throw Error("当前实例无权持久收紧推进策略。");
      try {
        if((await client.query("BEGIN")).command!=="BEGIN")throw Error("推进策略事务未开始。");
        // Cap this transaction only. pg_settings exposes lock_timeout in ms; zero is unlimited.
        const {rows:limits}=await client.query<{set_config:string}>(`
          SELECT set_config('lock_timeout',least(coalesce(nullif(setting::int,0),5000),5000)::text || 'ms',true)
          FROM pg_catalog.pg_settings WHERE name='lock_timeout' AND unit='ms' AND setting ~ '^[0-9]+$'`);
        if(limits.length!==1 || typeof limits[0]?.set_config!=="string" || !limits[0].set_config.trim())
          throw Error("未能限制推进策略锁等待。");
        const enforced=await readAdvanceEnforcement(client,"update");
        const {rows}=await client.query(`SELECT 1 FROM pg_locks
          WHERE pid=pg_backend_pid() AND locktype='advisory' AND granted
            AND mode='ExclusiveLock' AND classid=0 AND objid=7142531 AND objsubid=1
            AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`);
        if(rows.length!==1 || client!==owner || !accountsEnabled())throw Error("未持有原 Chat 单活。");
        if(!enforced && (await client.query(
          "UPDATE runtime_advance_policy SET enforced=true WHERE singleton AND NOT enforced")).rowCount!==1)
          throw Error("推进策略未生效。");
        if((await client.query("COMMIT")).command!=="COMMIT")throw Error("推进策略事务未提交。");
      } catch(error) {
        await client.query("ROLLBACK").catch(()=>{});
        throw error;
      }
    },
    async admit(id: string, body: unknown, limit: number, agUi?:AgUiAdmission, research?:WorkspaceResearchReference, discovery?:DiscoveryChatAdmission,executorAuthority?:ExecutorRunAuthority,legacyExecutorBudget?:LegacyExecutorBudgetBinding) {
      return transaction(async db => {
        await db.query("SELECT pg_advisory_xact_lock(7142532)");
        await bindAccountTask(db,id,body);
        await lockRuntimeSubmission(db, id);
        const raw = JSON.stringify(body), fingerprint = submissionFingerprint(raw);
        const task = (await db.query<Task>(`SELECT ${columns} FROM runtime_tasks WHERE id=$1`, [id])).rows[0];
        const existing = task ?? (await find(db, id));
        if (existing) {
          const same=agUi? (await db.query<{fingerprint:string}>("SELECT fingerprint FROM runtime_agui_runs WHERE id=$1",[id])).rows[0]?.fingerprint===agUi.fingerprint
            : existing.fingerprint===fingerprint;
          if(!same)throw new TaskConflict("该消息编号已经用于另一份提交。");
          const current = task ? {...task, created: Number(task.created), updated: Number(task.updated)} : view(existing as ChatRow);
          return {task: current, started: false};
        }
        // A real interrupt resume bypasses this only if admitAgUi atomically
        // claims the persisted original card in the same transaction.
        if(!agUi?.resume)assertRuntimeFreshAdmissionOpen();
        // Before a normal capacity return could commit a newly bound task.
        if(!agUi?.advanceProof && !agUi?.resume?.interruptId && await requiresProof(db,"share")){
          await checkLegacyAdmission(db,agUi?.threadId ?? (body as RuntimeTurnInput).conversationId,
            undefined,agUi?.workspaceReplies?.map(reply=>reply.runId),true);
        }
        if(discovery){
          if(!agUi)throw Error("发现操作必须绑定原生会话运行。");
        }else{
          const {rows} = await db.query<{active: number}>(`SELECT count(*)::int AS active FROM runtime_chat_messages m WHERE status='planning'
            ${accountsEnabled()?"AND EXISTS(SELECT 1 FROM account_resource_owners o JOIN account_accounts a ON a.id=o.account_id WHERE o.kind='task' AND o.id=m.id AND a.enabled)":""}`);
          if(rows[0].active>=limit)return;
        }
        // The global Chat gate and submission/account locks already protect
        // duplicate detection. Acquire Y before checking the signed view.
        if(agUi?.advanceProof){
          await lockWorkspaceResearchState(db,agUi.threadId);
          await checkAdvanceProof(db,agUi.threadId,agUi.advanceProof,agUi.previousTaskId,
            research?.revision??(body as RuntimeTurnInput).serverWorkspaceResearchAction?.expectedRevision,
            agUi.workspaceReplies?.map(reply=>reply.runId));
        }else if(agUi&&accountsEnabled()){
          await checkLegacyBranch(db,agUi.threadId,agUi.resume?.interruptId,agUi.workspaceReplies?.map(reply=>reply.runId));
        }
        if(research && agUi)await assertWorkspaceResearchBinding(db,agUi.threadId,research);
        if(executorAuthority&&agUi&&(body as RuntimeTurnInput).serverExecutorInput&&!(agUi.resume&&(body as RuntimeTurnInput).serverRuntimeAction)){
          const snapshot=await lockWorkspaceResearchState(db,agUi.threadId);
          if(snapshot.revision!==(body as RuntimeTurnInput).serverExecutorInput?.researchRevision)throw new WorkspaceResearchConflict(snapshot);
        }
        if(!agUi?.resume)await claimClarificationAnswer(db,id,body);
        const now = Date.now();
        const {rows: [saved]} = await db.query<ChatRow>(`
          INSERT INTO runtime_chat_messages(id,body,fingerprint,status,created,updated)
          VALUES ($1,$2,$3,'planning',$4,$4) RETURNING ${columns}`, [id, raw, fingerprint, now]);
        if(agUi){
          await admitAgUi(db,id,agUi,body as RuntimeTurnInput);
          await recordAdvanceAdmission(db,agUi.threadId,id,agUi.advanceProof?2:1);
        }
        await admitRuntimeActionSession(db,id,body as RuntimeTurnInput,agUi?.resume);
        if(legacyExecutorBudget)await admitLegacyExecutorBudget(db,id,body as RuntimeTurnInput,legacyExecutorBudget,agUi?.threadId);
        if(executorAuthority){if(!agUi)throw new TaskConflict("执行器授权必须绑定原生会话。");await admitExecutorAuthority(db,id,agUi.threadId,agUi.turnId,executorAuthority);}
        if(discovery?.kind==="operation"){
          const {operationId}=await discovery.admit(db);
          await handoffWorkspaceDiscoveryInTransaction(db,id,operationId,now);
          return {task:view({...saved,status:"handed_off"}),started:true};
        }
        if(discovery?.kind==="reference"){
          await finish(db,id,"complete",{result:discovery.result});
          return {task:view({...saved,status:"complete"}),started:true};
        }
        if(agUi?.resume?.operation){
          if(agUi.resume.status==="cancelled"){
            if((body as RuntimeTurnInput).serverRuntimeAction)await runtimeOperationTransactions.cancelForRunInTransaction(db,id);
            await finish(db,id,"cancelled",{error:"研究者明确放弃原追问。",code:"cancelled"});
            return {task:view({...saved,status:"cancelled"}),started:true};
          }
          if((body as RuntimeTurnInput).serverRuntimeAction){
            const task=await queue(db,id,body,{kind:runtimeActionCheckpointKind,phase:(body as RuntimeTurnInput).serverRuntimeAction!.phase},{created:now,handoff:true});
            await db.query("UPDATE runtime_chat_messages SET status='handed_off' WHERE id=$1",[id]);return {task,started:true};
          }
          const checkpoint:RuntimeStepState={kind:"runtime-turn-step.v1",fingerprint:runtimeTurnFingerprint(body as RuntimeTurnInput),
            startedAt:now,models:[],delegations:[],discoveryLog:{runId:id,messages:[]},ids:{},windows:[]};
          const task=await queue(db,id,body,checkpoint,{created:now,handoff:true});
          await db.query("UPDATE runtime_chat_messages SET status='handed_off' WHERE id=$1",[id]);
          return {task,started:true};
        }
        if(agUi?.resume?.status==="cancelled"){
          if(!await finish(db,id,"cancelled",{error:"研究者明确放弃原追问。",code:"cancelled"}))
            throw Error("未能保存原追问的放弃结果。");
          const closed=await find(db,id);
          if(closed?.status!=="cancelled")throw Error("无法核对原追问的放弃结果。");
          return {task:view(closed),started:true};
        }
        await write(db, id, {chatPhase: "foreground"}, now);
        return {task: view(saved), started: true};
      });
    },
    agUiWorkspaceRecord:(id:string)=>readAgUiWorkspaceRecord(pool,id),
    async agUiWorkspaceCall(id:string){return (await readAgUiWorkspaceRecord(pool,id))?.call;},
    agUiPendingWorkspaceCalls:(threadId:string,anchor?:string)=>pendingAgUiWorkspaceCalls(pool,threadId,anchor),
    checkAgUiWorkspace:(threadId:string,previousTaskId:string|undefined,replies:AgUiWorkspaceReply[])=>bindAgUiWorkspaceReplies(pool,threadId,previousTaskId,replies),
    agUiWorkspaceResults:(runId:string,threadId:string)=>agUiWorkspaceResults(pool,runId,threadId),
    async agUiFingerprint(id:string){return (await pool.query<{fingerprint:string}>("SELECT fingerprint FROM runtime_agui_runs WHERE id=$1",[id])).rows[0]?.fingerprint;},
    researchDelivery:(id:string,message?:string)=>readResearchDelivery(pool,id,message),
    agUiInterrupt:(id:string)=>readAgUiInterrupt(pool,id),
    resumeParent:(id:string)=>readResumeParent(pool,id),
    agUiPending:(threadId:string)=>pendingAgUiInterrupt(pool,threadId),
    agUiOperationInterrupt:(threadId:string,operation:OneEarthOperationReply)=>readAgUiOperationInterrupt(pool,threadId,operation),
    async agUiEvents(id:string,after=0){return (await pool.query<{seq:string;event:Payload}>("SELECT seq,event FROM runtime_agui_events WHERE run_id=$1 AND seq>$2 ORDER BY seq LIMIT 128",[id,after])).rows.map(row=>({seq:Number(row.seq),event:row.event}));},
    async appendAgUiText(id:string,delta:string){return transaction(async db=>{
      if(!(await db.query("SELECT id FROM runtime_chat_messages WHERE id=$1 AND status='planning' FOR UPDATE",[id])).rowCount)return false;
      return appendAgUiText(db,id,delta);
    });},
    async append(id: string, event: Payload) {
      await transaction(async db => {
        const result = await db.query("SELECT id FROM runtime_chat_messages WHERE id=$1 AND status='planning' FOR UPDATE", [id]);
        if (result.rowCount) await write(db, id, event, Date.now());
      });
    },
    finish: (id: string, status: "complete" | "failed", payload: Payload) => transaction(db => finish(db, id, status, payload)),
    cancel: (db: PoolClient, id: string, payload: Payload) => finish(db, id, "cancelled", payload),
    async waitForWorkspaceEffect(id:string,body:RuntimeTurnInput,pageHash:string,command:WorkspaceEffectCommand,result:DiscoveryResponse){
      const retained=retainedWorkspaceEffectResult(result);
      if(command.kind==="flight")retained.message="已为本轮保存飞行目标。目录查询须等待原页面的真实到达回执。";
      return transaction(async db=>{
        const {rows:[message]}=await db.query<{body:string;created:string}>(
          "SELECT body,created FROM runtime_chat_messages WHERE id=$1 AND status='planning' FOR UPDATE",[id]);
        if(!message)return false;
        const original=JSON.parse(message.body) as RuntimeTurnInput;
        if(original.conversationId!==body.conversationId||original.turnId!==body.turnId)throw Error("工作台待办归属不一致。");
        const now=Date.now(),effect=newWorkspaceEffect({runId:id,conversationId:body.conversationId,turnId:body.turnId},command,now);
        const checkpoint={kind:"workspace-action-effect.v1",effectId:effect.effectId,result:retained,cancelledResult:retained,failedResult:retained};
        await queue(db,id,original,checkpoint,{created:Number(message.created),handoff:true,workspaceEffectExpires:effect.expiresAt});
        await saveWorkspaceEffect(db,effect,pageHash,now);
        await db.query("UPDATE runtime_chat_messages SET status='handed_off',updated=$2 WHERE id=$1",[id,now]);
        return true;
      });
    },
    async promote(id: string, handoff?: Payload, checkpoint?: Payload) {
      return transaction(async db => {
        const {rows: [message]} = await db.query<{body: string; created: string}>(`
          SELECT body,created FROM runtime_chat_messages WHERE id=$1 AND status='planning' FOR UPDATE`, [id]);
        if (!message) return false;
        await queue(db, id, JSON.parse(message.body), checkpoint, {created: Number(message.created), handoff: true});
        await db.query("UPDATE runtime_chat_messages SET status='handed_off',handoff=$2,updated=$3 WHERE id=$1",
          [id, handoff ?? null, Date.now()]);
        return true;
      });
    },
    async handoff(id: string) {
      return (await pool.query<{handoff: Payload | null}>(
        "SELECT handoff FROM runtime_chat_messages WHERE id=$1 AND status='handed_off'", [id])).rows[0]?.handoff ?? undefined;
    },
    release() { readyOwner=undefined; owner?.release(true); owner = undefined; },
  };
}

export type PostgresChatMessages = ReturnType<typeof postgresChatMessages>;
