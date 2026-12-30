import {AgUiInputError} from "./ag-ui-input";
import {assertRuntimeFreshAdmissionOpen} from "./runtime-fresh-admission";
import {advanceSchema} from "./research-advance";
import {workspaceResearchSchema} from "./workspace-research-state";
import {sameSelectedCell} from "./research-authority";
import {researchDeliverySchema} from "./runtime-research-context";
import {accountSchema} from "./account-store";
import {accountsEnabled,bindAccountTask,accountTaskEnabledSql,accountTaskActive} from "./account-ownership";
import {runtimeActionRegistrySchema} from "./runtime-action-registry";
import {nativeRuntimeActionSchema} from "./native-executors/checkpoint";
import {workspaceCollectionSnapshotsSchema} from "./workspace-collection-snapshots";
import {runtimeActionSchema} from "./runtime-action-admission";
import {cancelledWorkspaceDiscoveryReceipt} from "./workspace-discovery-cancellation";
import {finishAgUi,projectAgUiProgress,projectAgUiResearchProgress,projectAgUiSummary,readAgUiResearchProgress} from "./ag-ui-persistence";
import type {RuntimePhase,RemoteStop} from "../src/domain/runtime-status";
import {randomUUID} from "node:crypto";
import {runtimeTaskLease,runtimeTaskLeaseMs,runtimeStepConcurrency,type RuntimeTaskLease} from "./runtime-task-lease";
import {forgetTaskLease,renewTaskLease,taskLeaseNowSql} from "./postgres-task-lease";
import type { PoolClient } from "pg";
import { productDatabase } from "./product-database";
import { cancellationReceipt,TaskConflict,type CancelledStepQuery,type ResearchExecutionReceipt,type TaskStore,type Task,type Payload,type TaskStatus } from "./task-store";
import {conversationHistorySchema, postgresConversationHistory} from "./postgres-conversation-history";
import {chatSchema, readAdvanceEnforcement, claimClarificationAnswer, lockRuntimeSubmission, postgresChatMessages, submissionFingerprint, type PostgresChatMessages} from "./postgres-chat-messages";
import {cataloguePresentationSchema,postgresCataloguePresentation,type CataloguePresentationStore} from "./postgres-catalogue-presentation";
import {cancelWorkspaceEffect,postgresWorkspaceEffects,workspaceEffectsSchema,type WorkspaceEffectsStore} from "./postgres-workspace-effects";
import {postgresRuntimeOperations,runtimeOperationsSchema,runtimeOperationTransactions,type RuntimeOperationsStore,type RuntimeOperationBody} from "./runtime-operations";
import {projectAgUiOperationResearchProgress} from "./ag-ui-run-progress";
import {readResearchFocus} from "../src/domain/research-region";
import {readResearchProgressFact} from "./research-progress";
import {runtimeModelBudgetSchema} from "./runtime-model-budget";
import {executorWaitEvent,runtimeActionCheckpointKind} from "./runtime-action-session";

import {isRuntimeStep,stopRecheckIntervalMs,workspaceDiscoveryStepKind} from "./runtime-step";

type StoreTask=Task&{task_type?:"run"|"operation"};
function isRuntimeActionDiscoveryWait(checkpoint?:Payload|null){
  return checkpoint?.kind===runtimeActionCheckpointKind&&checkpoint.waitingOnDiscovery===true;
}

function isRuntimeActionWait(checkpoint?:Payload|null){
  return isRuntimeActionDiscoveryWait(checkpoint)||checkpoint?.kind===runtimeActionCheckpointKind&&typeof checkpoint.executorWaitStarted==="number";
}

// Called with the running task row locked. Only the last delegation can be
// awaiting acceptance; an earlier unresolved entry must not mask a later step.
async function keepRuntimeWait(db:PoolClient,id:string,checkpoint?:Payload|null){
  if(isRuntimeActionWait(checkpoint))return true;
  if(!isRuntimeStep(checkpoint)||!Array.isArray(checkpoint.delegations))return false;
  const entry=checkpoint.delegations.at(-1);
  if(!entry||(entry.operation!=="discover"&&entry.operation!=="read"))return false;
  if(entry.protocol==="v1"||entry.v1Attempted||entry.v1Completed||entry.binding||entry.receipt||entry.result!==undefined)return false;
  const attempts=entry.submissionAttempts??0;
  if(entry.submitted!==true&&!(Number.isSafeInteger(attempts)&&attempts>0))return false;
  if(entry.issue!==undefined&&entry.issue!=="unconfirmed"&&entry.issue!=="unavailable")return false;

  // durableTask clears issue before lookup. Preserve only the latest public
  // wait for this operation, never infer a pending phase from a legacy checkpoint.
  const {rows}=await db.query<{phase:RuntimePhase|null}>(`SELECT payload->'runtimePhase' AS phase FROM runtime_events
    WHERE id=$1 AND payload ? 'runtimePhase' ORDER BY seq DESC LIMIT 1`,[id]);
  const latest=rows[0]?.phase;
  return latest?.phase==="waiting-discovery"&&latest.operation===entry.operation&&latest.acceptance==="unconfirmed";
}

export type RuntimeAdvanceMode=NonNullable<Parameters<typeof postgresChatMessages>[3]>;

export function postgresTaskStore(namespace:"runtime",advanceMode?:RuntimeAdvanceMode):Promise<TaskStore & {chat:PostgresChatMessages;cataloguePresentation:CataloguePresentationStore;workspaceEffects:WorkspaceEffectsStore;operations:RuntimeOperationsStore}>;
export function postgresTaskStore(namespace:"discovery"):Promise<TaskStore>;
export async function postgresTaskStore(namespace:"runtime"|"discovery",advanceMode:RuntimeAdvanceMode="compat"):Promise<TaskStore>{
  if(namespace==="runtime"&&advanceMode!=="compat"&&advanceMode!=="enforce")throw new TypeError("Invalid runtime advance mode");
  const pool=productDatabase(namespace==="runtime"?"RUNTIME":"DISCOVERY");
  const tasks=namespace+"_tasks", events=namespace+"_events";
  const lock=namespace==="runtime"?7142501:7142502;
  async function transaction<T>(work:(client:PoolClient)=>Promise<T>):Promise<T>{
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      const result=await work(client);
      await client.query("COMMIT");
      return result;
    }catch(error){
      await client.query("ROLLBACK").catch(()=>{});
      throw error;
    }finally{client.release();}
  }
  try{
    await transaction(async db=>{
      await db.query("SELECT pg_advisory_xact_lock($1::bigint)",[lock+10]);
      if(namespace==="runtime"&&!accountsEnabled()&&(await db.query("SELECT to_regclass('account_accounts') present")).rows[0]?.present&&
        (await db.query("SELECT 1 FROM account_accounts LIMIT 1")).rowCount)throw Error("运行时库已有账号数据，必须启用 ONEEARTH_ACCOUNTS_ENABLED=1；不能降级为匿名访问。");
      // Take the lock runtime ALTER needs before the task index can take a ShareLock.
      await db.query(`
        CREATE TABLE IF NOT EXISTS ${tasks} (
          id uuid PRIMARY KEY, body text NOT NULL, fingerprint text NOT NULL,
          status text NOT NULL CHECK(status IN ('queued','running','complete','failed','cancelled')),
          created bigint NOT NULL, updated bigint NOT NULL
        );
        ${namespace==="runtime"?"LOCK TABLE runtime_tasks IN ACCESS EXCLUSIVE MODE;":""}
        CREATE INDEX IF NOT EXISTS ${tasks}_queue ON ${tasks}(status, created);
        CREATE TABLE IF NOT EXISTS ${events} (
          seq bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          id uuid NOT NULL REFERENCES ${tasks}(id), at bigint NOT NULL, payload jsonb NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ${events}_replay ON ${events}(id,seq);`);
      if(namespace==="runtime"){
        if(accountsEnabled())await db.query(accountSchema);
        await db.query(`
          ALTER TABLE runtime_tasks ADD COLUMN IF NOT EXISTS lease_owner uuid;
          ALTER TABLE runtime_tasks ADD COLUMN IF NOT EXISTS lease_until bigint;
          ALTER TABLE runtime_tasks ADD COLUMN IF NOT EXISTS lease_fence bigint NOT NULL DEFAULT 0;
          ALTER TABLE runtime_tasks ADD COLUMN IF NOT EXISTS recovered_fence bigint NOT NULL DEFAULT -1;
          CREATE TABLE IF NOT EXISTS runtime_steps (
            id uuid PRIMARY KEY REFERENCES runtime_tasks(id), checkpoint jsonb NOT NULL, wake_at bigint
          );
          CREATE TABLE IF NOT EXISTS runtime_confirmations (
            task_id uuid PRIMARY KEY REFERENCES runtime_tasks(id), parent_task_id uuid,
            decision jsonb, proposal jsonb
          );
          CREATE TABLE IF NOT EXISTS runtime_remote_stops (
            task_id uuid NOT NULL REFERENCES runtime_tasks(id),discovery_id text NOT NULL,state text NOT NULL,
            remote_state text,updated bigint NOT NULL,PRIMARY KEY(task_id,discovery_id)
          );
          CREATE TABLE IF NOT EXISTS runtime_references (
            task_id uuid NOT NULL REFERENCES runtime_tasks(id), ordinal integer NOT NULL,
            source_channel text, reference jsonb NOT NULL, PRIMARY KEY(task_id,ordinal)
          );`);
        await db.query(chatSchema);
        if(await readAdvanceEnforcement(db,"read") && !accountsEnabled())
          throw Error("已收紧推进策略的运行时库不能匿名打开。");
        await db.query(researchDeliverySchema);
        await db.query(cataloguePresentationSchema);
        await db.query(workspaceEffectsSchema);
        await db.query(conversationHistorySchema);
        if(accountsEnabled()){
          await db.query(workspaceResearchSchema);
          await db.query(advanceSchema);
        }
        // Chat startup can reconcile request receipts before acquiring any model capacity.
        await db.query(runtimeModelBudgetSchema);
        await db.query(runtimeOperationsSchema);
        await db.query(runtimeActionSchema);
        await db.query(workspaceCollectionSnapshotsSchema);
        await db.query(runtimeActionRegistrySchema);
        await db.query(nativeRuntimeActionSchema);
      }else{
        await db.query(`
          CREATE TABLE IF NOT EXISTS discovery_findings (
            task_id uuid NOT NULL REFERENCES discovery_tasks(id), seq bigint NOT NULL,
            finding jsonb NOT NULL, PRIMARY KEY(task_id,seq)
          );
          CREATE TABLE IF NOT EXISTS discovery_channels (
            task_id uuid NOT NULL REFERENCES discovery_tasks(id), channel text NOT NULL,
            state jsonb NOT NULL, PRIMARY KEY(task_id,channel)
          );
          CREATE TABLE IF NOT EXISTS discovery_papers (
            id text PRIMARY KEY, task_id uuid NOT NULL REFERENCES discovery_tasks(id), record jsonb NOT NULL
          );`);
      }
    });
  }catch(error){await pool.end();throw error;}
  function row({task_type:_type,...value}:StoreTask):Task{
    return {...value,created:Number(value.created),updated:Number(value.updated)};
  }
  async function write(db:PoolClient,id:string,payload:Payload,at=Date.now()){
    const saved=await db.query(`INSERT INTO ${events}(id,at,payload) VALUES ($1,$2,$3::jsonb) RETURNING seq`,
      [id,at,JSON.stringify(payload)]);
    if(namespace==="runtime"){
      await projectAgUiProgress(db,id,payload);
      await projectAgUiResearchProgress(db,id,payload);
      await projectAgUiSummary(db,id,payload,String(saved.rows[0].seq));
    }
    if(namespace==="discovery"&&payload.finding){
      await db.query("INSERT INTO discovery_findings(task_id,seq,finding) VALUES ($1,$2,$3::jsonb)",
        [id,saved.rows[0].seq,JSON.stringify(payload.finding)]);
    }
  }
  async function owns(db:PoolClient,id:string,strict=false){
    const lease=runtimeTaskLease.getStore();if(namespace!=="runtime"||!lease||lease.id!==id)return !strict;
    return !!(await db.query(`SELECT 1 FROM runtime_tasks WHERE id=$1 AND lease_owner=$2 AND lease_fence=$3 AND lease_until>${taskLeaseNowSql}`,[id,lease.owner,lease.fence])).rowCount;
  }
  async function lockRunningTaskWithCheckpoint(db:PoolClient,id:string){
    const {rows:[task]}=await db.query<Pick<StoreTask,"task_type">&{checkpoint:Payload|null}>(`SELECT t.task_type,s.checkpoint
      FROM runtime_tasks t LEFT JOIN runtime_steps s ON s.id=t.id WHERE t.id=$1 AND t.status='running' FOR UPDATE OF t`,[id]);
    return task;
  }
  async function submit(db:PoolClient,id:string,body:unknown,checkpoint?:Payload,options?:{created:number;handoff:true;workspaceEffectExpires?:number}){
    // Only Chat supplies the private queue options. Neither body nor checkpoint
    // can turn the public submit method into a handoff or a proved admission.
    const replayOnly=namespace==="runtime"&&!options?.handoff&&advanceMode==="enforce"&&accountsEnabled();
    if(namespace==="runtime")await bindAccountTask(db,id,body);
    const raw=JSON.stringify(body), hash=submissionFingerprint(raw), now=Date.now();
    if(namespace==="runtime"&&!options?.handoff){
      // A replay-only caller already holds the account and resource locks and
      // cannot insert. Do not wait for a Chat submission lock while holding them.
      if(!replayOnly)await lockRuntimeSubmission(db,id);
      const existing=await chat?.existing(db,id);
      if(existing||replayOnly||await readAdvanceEnforcement(db,"share")){
        if(existing&&existing.fingerprint!==hash)throw new TaskConflict("该编号已用于另一条 Chat 消息。");
        const current=(await db.query<Task>("SELECT * FROM runtime_tasks WHERE id=$1",[id])).rows[0];
        if(existing)return current?row(current):existing;
        if(current){
          if(current.fingerprint!==hash)throw new TaskConflict("该任务编号已经用于另一份提交。");
          return row(current);
        }
        assertRuntimeFreshAdmissionOpen();
        throw new AgUiInputError("请刷新当前会话后重新提交。",409,"ADVANCE_REFRESH_REQUIRED");
      }
    }
    const executorWaiting=options?.handoff&&checkpoint?.kind===runtimeActionCheckpointKind&&typeof checkpoint.executorWaitStarted==="number";
    const waiting=options?.workspaceEffectExpires!==undefined||executorWaiting;
    const inserted=await db.query<Task>(`INSERT INTO ${tasks}(id,body,fingerprint,status,created,updated)
      VALUES ($1,$2,$3,$6,$4,$5) ON CONFLICT(id) DO NOTHING RETURNING *`,[id,raw,hash,options?.created??now,now,waiting?"running":"queued"]);
    if(!inserted.rowCount){
      const previous=(await db.query<Task>(`SELECT * FROM ${tasks} WHERE id=$1`,[id])).rows[0];
      if(!previous||previous.fingerprint!==hash)throw new TaskConflict("该任务编号已经用于另一份提交。");
      return row(previous);
    }
    if(namespace==="runtime"&&!options?.handoff)await claimClarificationAnswer(db,id,body);
    if(checkpoint){
      if(namespace!=="runtime")throw Error("持久研究步骤仅属于运行时。");
      await db.query("INSERT INTO runtime_steps VALUES($1,$2::jsonb,$3)",[id,JSON.stringify(checkpoint),options?.workspaceEffectExpires??now]);
    }
    const decision=(body as {questionDecision?:{checkMessageId?:string}})?.questionDecision;
    if(namespace==="runtime"&&decision){
      await db.query("INSERT INTO runtime_confirmations(task_id,parent_task_id,decision) VALUES ($1,$2,$3::jsonb)",
        [id,decision.checkMessageId,JSON.stringify(decision)]);
    }
    if(waiting){
      await db.query("UPDATE runtime_tasks SET recovered_fence=lease_fence WHERE id=$1",[id]);
      await write(db,id,{...(executorWaiting?executorWaitEvent:{runtimePhase:{phase:"waiting-workspace"}}),chatPhase:"research"},now);
    }else await write(db,id,{queued:true,queuedAt:now,runtimePhase:{phase:"queued"},...(options?.handoff?{chatPhase:"research"}:{})},now);
    return row(inserted.rows[0]);
  }
  const chat=namespace==="runtime"?postgresChatMessages(pool,transaction,submit,advanceMode):undefined;
  const cataloguePresentation=namespace==="runtime"?postgresCataloguePresentation(pool,transaction):undefined;
  const workspaceEffects=namespace==="runtime"?postgresWorkspaceEffects(pool,transaction):undefined;
  const operations=namespace==="runtime"?postgresRuntimeOperations(pool,transaction):undefined;
  const get=async(id:string)=>{
    const result=await pool.query<Task>(`SELECT * FROM ${tasks} WHERE id=$1`,[id]);
    return result.rows[0] ? row(result.rows[0]) : chat?.get(id);
  };
  async function finish(id:string,status:Exclude<TaskStatus,"queued"|"running">,payload:Payload){
    return transaction(async db=>{
      if(status==="cancelled"&&await chat?.cancel(db,id,payload))return true;
      const selected=(await db.query<StoreTask>(`SELECT * FROM ${tasks} WHERE id=$1 FOR UPDATE`,[id])).rows[0];
      if(selected?.task_type==="operation"){
        // Runtime tasks are the shared queue. An operation is not a native Chat run.
        return runtimeOperationTransactions.finishInTransaction(db,id,status,payload);
      }
      if(!await owns(db,id))return false;
      const now=Date.now();
      const updated=await db.query(`UPDATE ${tasks} SET status=$1,updated=$2 WHERE id=$3 AND status IN ('running','queued')`,[status,now,id]);
      if(!updated.rowCount)return false;
      if(namespace==="runtime"&&status!=="complete"&&payload.result===undefined){
        const checkpoint=(await db.query<{checkpoint:Payload}>("SELECT checkpoint FROM runtime_steps WHERE id=$1",[id])).rows[0]?.checkpoint;
        const retained=checkpoint?.[status==="cancelled"?"cancelledResult":"failedResult"];
        if(retained)payload={...payload,result:retained};
      }
      if(namespace==="runtime"){
        if(status==="cancelled"){
          await runtimeOperationTransactions.cancelForRunInTransaction(db,id,cancelledWorkspaceDiscoveryReceipt);
          await cancelWorkspaceEffect(db,id);
        }
        await finishAgUi(db,id,status,payload);
      }
      await write(db,id,{...payload,...(namespace==="runtime"?{runtimePhase:{phase:status}}:{})},now);
      if(namespace==="runtime"&&status==="cancelled"){
        const {rows}=await db.query<{discoveryId:string;state:string}>(`SELECT binding->>'discoveryId' AS "discoveryId",binding->>'state' AS state FROM (
          SELECT DISTINCT ON (COALESCE(payload->'discoveryBinding',payload->'sourceReadBinding')->>'discoveryId') COALESCE(payload->'discoveryBinding',payload->'sourceReadBinding') AS binding
          FROM runtime_events WHERE id=$1 AND (payload ? 'discoveryBinding' OR payload ? 'sourceReadBinding')
          ORDER BY COALESCE(payload->'discoveryBinding',payload->'sourceReadBinding')->>'discoveryId',seq DESC
        ) latest WHERE binding->>'state' NOT IN ('TASK_STATE_COMPLETED','TASK_STATE_FAILED','TASK_STATE_CANCELED','TASK_STATE_REJECTED')`,[id]);
        for(const binding of rows){
          if(!binding.discoveryId)continue;
          await db.query("INSERT INTO runtime_remote_stops VALUES($1,$2,'pending',NULL,$3) ON CONFLICT DO NOTHING",[id,binding.discoveryId,now]);
          await write(db,id,{remoteStop:{discoveryTaskId:binding.discoveryId,state:"pending"},runtimePhase:{phase:"cancel-pending"}},now);
        }
      }
      const result=payload.result as {
        questionCheck?:unknown;
        answerNotes?:{references?:{sourceChannel?:string}[]};
        sourceStatus?:{source:string}[];
        papers?:{id:string}[];
      }|undefined;
      if(namespace==="runtime"){
        if(result?.questionCheck)await db.query(`INSERT INTO runtime_confirmations(task_id,proposal)
          VALUES ($1,$2::jsonb) ON CONFLICT(task_id) DO UPDATE SET proposal=EXCLUDED.proposal`,[id,JSON.stringify(result.questionCheck)]);
        const references=result?.answerNotes?.references || [];
        for(const [index,reference] of references.entries())
          await db.query("INSERT INTO runtime_references VALUES($1,$2,$3,$4::jsonb)",
            [id,index+1,reference.sourceChannel??null,JSON.stringify(reference)]);
      }else{
        for(const channel of result?.sourceStatus || [])
          await db.query(`INSERT INTO discovery_channels VALUES($1,$2,$3::jsonb)
            ON CONFLICT(task_id,channel) DO UPDATE SET state=EXCLUDED.state`,[id,channel.source,JSON.stringify(channel)]);
        for(const record of result?.papers || [])
          await db.query("INSERT INTO discovery_papers VALUES($1,$2,$3::jsonb) ON CONFLICT(id) DO NOTHING",
            [record.id,id,JSON.stringify(record)]);
      }
      return true;
    });
  }
  let workerConnection:PoolClient|undefined;
  let firstRecovery=true;
  const owned=new Map<string,RuntimeTaskLease>();
  const store={
    ...(chat?{chat,cataloguePresentation,workspaceEffects,operations,researchHandoff:chat.handoff,workspaceReceipt:chat.workspaceReceipt,conversationHistory:postgresConversationHistory(pool),workspaceDiscoveryArchive:chat.workspaceDiscoveryArchive}:{}),
    get,
    ...(namespace==="runtime"?{async researchExecution(id:string):Promise<ResearchExecutionReceipt|undefined>{
      const {rows: [task]}=await pool.query<{status: TaskStatus}>("SELECT status FROM runtime_tasks WHERE id=$1", [id]);
      if(!task)return;
      const {rows}=await pool.query<{taskId: string; messageId: string; state: string; operation: "discover" | "read"}>(`
        SELECT binding->>'discoveryId' AS "taskId", binding->>'messageId' AS "messageId", binding->>'state' AS state, operation
        FROM (
          SELECT DISTINCT ON (binding->>'messageId') binding, operation, seq
          FROM (
            SELECT COALESCE(payload->'discoveryBinding',payload->'sourceReadBinding') AS binding, seq,
              CASE WHEN payload ? 'discoveryBinding' THEN 'discover' ELSE 'read' END AS operation
            FROM runtime_events WHERE id=$1 AND (payload ? 'discoveryBinding' OR payload ? 'sourceReadBinding')
          ) receipts WHERE binding->>'discoveryId' IS NOT NULL AND binding->>'messageId' IS NOT NULL AND binding->>'state' IS NOT NULL
          ORDER BY binding->>'messageId',seq DESC
        ) latest ORDER BY seq DESC LIMIT 6`, [id]);
      return {status:task.status,bindings:rows};
    },async materialEvents(id:string){
      const result=await pool.query<{seq:string;at:string;payload:Payload}>(`SELECT seq,at,payload FROM runtime_events
        WHERE id=$1 AND jsonb_typeof(payload->'researchMaterials')='object' ORDER BY seq`,[id]);
      return result.rows.map(({seq,at,payload})=>({...payload,seq:Number(seq),at:Number(at),taskId:id}));
    }}:{}),
    async terminal(id){
      const result=await pool.query<{payload:Payload}>(`SELECT e.payload FROM ${events} e JOIN ${tasks} t ON t.id=e.id
        WHERE e.id=$1 AND t.status NOT IN ('queued','running') AND NOT(e.payload ? 'cancellationReceipt')
          AND NOT(e.payload ? 'remoteStop' AND NOT(e.payload ? 'error' OR e.payload ? 'result')) ORDER BY e.seq DESC LIMIT 1`,[id]);
      return result.rows[0]?.payload??chat?.terminal(id);
    },
    async submit(id,body,checkpoint){
      return transaction(db=>submit(db,id,body,checkpoint));
    },
    async claim(){
      return transaction(async db=>{
        // Keep application time for wake_at, updated and events. Lease time comes from PostgreSQL.
        const now=Date.now();
        if(namespace==="runtime"){
          await db.query("SELECT pg_advisory_xact_lock(7142541)");
          const count=Number((await db.query(`WITH tick AS MATERIALIZED (SELECT ${taskLeaseNowSql} AS ms)
            SELECT count(*) AS n FROM runtime_tasks t WHERE status='running' AND lease_until>(SELECT ms FROM tick)
            ${accountsEnabled()?"AND EXISTS(SELECT 1 FROM account_resource_owners o JOIN account_accounts a ON a.id=o.account_id WHERE o.kind='task' AND o.id=t.id AND a.enabled)":""}`)).rows[0].n);
          if(count>=runtimeStepConcurrency())return;
        }
        const selected=(await db.query<StoreTask>(namespace==="runtime"?`WITH tick AS MATERIALIZED (SELECT ${taskLeaseNowSql} AS ms)
          SELECT t.* FROM runtime_tasks t LEFT JOIN runtime_steps s ON s.id=t.id
          WHERE (t.status='queued' OR (t.status='running' AND s.wake_at<=$1)) AND (t.lease_until IS NULL OR t.lease_until<=(SELECT ms FROM tick))
          ${accountsEnabled()?"AND EXISTS(SELECT 1 FROM account_resource_owners o JOIN account_accounts a ON a.id=o.account_id WHERE o.kind='task' AND o.id=t.id AND a.enabled)":""}
          ORDER BY t.updated,t.created,t.id LIMIT 1 FOR UPDATE OF t SKIP LOCKED`:`SELECT * FROM ${tasks} WHERE status='queued'
          ORDER BY created,id LIMIT 1 FOR UPDATE SKIP LOCKED`,namespace==="runtime"?[now]:[])).rows[0];
        if(!selected)return;
        let lease:RuntimeTaskLease|undefined;
        if(namespace==="runtime"){
          const owner=randomUUID();
          const {rows:[saved]}=await db.query<{lease_fence:string}>(`UPDATE runtime_tasks SET status='running',updated=$2,lease_owner=$3,
            lease_until=${taskLeaseNowSql}+$4::bigint,lease_fence=lease_fence+1 WHERE id=$1 RETURNING lease_fence`,[selected.id,now,owner,runtimeTaskLeaseMs]);
          lease={id:selected.id,owner,fence:Number(saved.lease_fence)};owned.set(selected.id,lease);
        }else await db.query(`UPDATE ${tasks} SET status='running',updated=$1 WHERE id=$2`,[now,selected.id]);
        let body=JSON.parse(selected.body);
        if(selected.task_type==="operation"){
          const {rows:[operation]}=await db.query<{body:RuntimeOperationBody}>("UPDATE runtime_operations SET suspended=false WHERE operation_id=$1 RETURNING body",[selected.id]);
          if(!operation)throw Error("操作队列缺少原记录。");
          body=operation.body;
        }
        const step=namespace==="runtime"?(await db.query<{checkpoint:Payload}>("UPDATE runtime_steps SET wake_at=NULL WHERE id=$1 RETURNING checkpoint",[selected.id])).rows[0]:undefined;
        if(selected.task_type!=="operation"&&(selected.status==="queued"||!await keepRuntimeWait(db,selected.id,step?.checkpoint))){
          await write(db,selected.id,{...(selected.status==="queued"?{started:true,startedAt:now}:{}),runtimePhase:{phase:selected.status==="queued"?"executing":"resuming"}},now);
        }
        return {id:selected.id,body,...(step?{checkpoint:step.checkpoint}:{}),...(lease?{lease}:{})};
      });
    },
    async append(id,payload){
      await transaction(async db=>{
        const active=await db.query<StoreTask>(`SELECT * FROM ${tasks} WHERE id=$1 AND status='running' FOR UPDATE`,[id]);
        if(active.rows[0]&&active.rows[0].task_type!=="operation"&&await owns(db,id))await write(db,id,payload);
      });
    },
    finish,
    ...(namespace==="runtime"?{
      researchProgress:(id:string)=>readAgUiResearchProgress(pool,id),
      async runtimeStatus(id:string){
        const {rows:[latest]}=await pool.query<{phase:RuntimePhase}>(`SELECT payload->'runtimePhase' AS phase FROM (
          SELECT seq,payload FROM runtime_events WHERE id=$1
          UNION ALL SELECT e.seq,e.payload FROM runtime_chat_events e
          JOIN runtime_chat_messages m ON m.id=e.id WHERE e.id=$1 AND m.status='planning'
        ) events WHERE payload ? 'runtimePhase' ORDER BY seq DESC LIMIT 1`,[id]);
        const {rows}=await pool.query<{discoveryTaskId:string;state:RemoteStop["state"];remoteState?:string}>(`SELECT discovery_id AS "discoveryTaskId",state,remote_state AS "remoteState" FROM runtime_remote_stops WHERE task_id=$1 ORDER BY CASE state WHEN 'pending' THEN 0 WHEN 'unconfirmed' THEN 1 ELSE 2 END,updated DESC`,[id]);
        const receipts=rows.map(({remoteState,...receipt})=>({...receipt,...(remoteState?{remoteState}:{})}));
        const phase=latest?.phase??((await get(id))?.status);
        return {runtimePhase:typeof phase==="string"?{phase:phase==="running"?"executing":phase}:phase,...(receipts.length?{remoteStop:receipts[0],remoteStops:receipts}:{})};
      },
      async recordRemoteStop(id:string,receipt:RemoteStop){return transaction(async db=>{
        const {rows:[task]}=await db.query<Pick<StoreTask,"task_type">>("SELECT task_type FROM runtime_tasks WHERE id=$1 AND status='cancelled' FOR UPDATE",[id]);
        if(!task)return false;
        const checkedAt=Date.now();
        const changed=await db.query(`INSERT INTO runtime_remote_stops VALUES($1,$2,$3,$4,$5) ON CONFLICT(task_id,discovery_id) DO UPDATE SET state=EXCLUDED.state,remote_state=EXCLUDED.remote_state,updated=EXCLUDED.updated
          WHERE runtime_remote_stops.state<>'confirmed' AND (runtime_remote_stops.state,runtime_remote_stops.remote_state) IS DISTINCT FROM (EXCLUDED.state,EXCLUDED.remote_state)`,[id,receipt.discoveryTaskId,receipt.state,receipt.remoteState??null,checkedAt]);
        if(!changed.rowCount){
          if(receipt.state==="unconfirmed")await db.query("UPDATE runtime_remote_stops SET updated=$3 WHERE task_id=$1 AND discovery_id=$2 AND state='unconfirmed'",[id,receipt.discoveryTaskId,checkedAt]);
          return false;
        }
        if(task.task_type!=="operation"){
          const pending=(await db.query("SELECT 1 FROM runtime_remote_stops WHERE task_id=$1 AND state='pending' LIMIT 1",[id])).rowCount;
          await write(db,id,{remoteStop:receipt,runtimePhase:{phase:pending?"cancel-pending":"cancelled"}});
        }
        return true;
      });},
      async dueRemoteStops(retryBefore:number,id?:string){
        return (await pool.query<{id:string;discoveryTaskId:string}>(`SELECT task_id AS id,discovery_id AS "discoveryTaskId" FROM runtime_remote_stops
          WHERE (state='pending' OR (state='unconfirmed' AND updated<=$1)) AND ($2::uuid IS NULL OR task_id=$2)
            AND EXISTS(SELECT 1 FROM runtime_tasks t WHERE t.id=task_id AND t.status='cancelled' AND ${accountTaskEnabledSql("t")})
          ORDER BY CASE state WHEN 'pending' THEN 0 ELSE 1 END,updated,task_id,discovery_id LIMIT 16`,[retryBefore,id??null])).rows;
      },
      async spatialExecution(id:string,lease:RuntimeTaskLease|undefined,selection?:import("./research-authority").SampleScope){
        if(namespace!=="runtime"||lease&&lease.id!==id)return;
        const {rows:[row]}=await pool.query<{body:string;epoch:string}>(lease?
          `SELECT t.body, t.lease_fence::text AS epoch FROM runtime_tasks t
            WHERE t.id=$1 AND t.status='running' AND t.lease_owner=$2 AND t.lease_fence=$3
              AND t.lease_until>${taskLeaseNowSql} AND ${accountTaskEnabledSql("t")}`:
          `SELECT t.body, t.created::text || ':' || t.fingerprint AS epoch FROM runtime_chat_messages t
            WHERE t.id=$1 AND t.status='planning' AND ${accountTaskEnabledSql("t")}`,
          lease?[id,lease.owner,lease.fence]:[id]);
        if(!row)return;
        if(selection){
          const original=JSON.parse(row.body);
          const context=original.context??original.body?.context;
          if(!Array.isArray(context?.attachedScope)||!context.attachedScope.some((item:{kind?:string;selection?:import("./research-authority").SampleScope})=>
            item.kind==="grid"&&sameSelectedCell(selection,item.selection)))return;
        }
        return row.epoch;
      },
      async renewLease(lease:RuntimeTaskLease,onCancelled?:()=>void){
        let cancelled=false;
        const renewed=await transaction(db=>renewTaskLease(db,lease,runtimeTaskLeaseMs,
          accountTaskEnabledSql,()=>{cancelled=true;}));
        // Only advertise cancellation after the transaction succeeded.
        if(cancelled)onCancelled?.();
        return renewed;
      },
      async releaseLease(lease:RuntimeTaskLease){
        try{
          await pool.query("UPDATE runtime_tasks SET lease_owner=NULL,lease_until=NULL WHERE id=$1 AND lease_owner=$2 AND lease_fence=$3",[lease.id,lease.owner,lease.fence]);
        }finally{
          forgetTaskLease(owned,lease);
        }
      },
      async step(id:string){return (await pool.query<{checkpoint:Payload}>("SELECT checkpoint FROM runtime_steps WHERE id=$1",[id])).rows[0]?.checkpoint;},
      async clearStep(id:string){return transaction(async db=>{
        if(!(await db.query("SELECT id FROM runtime_tasks WHERE id=$1 AND status='running' AND task_type='run' FOR UPDATE",[id])).rowCount||!await owns(db,id))return false;
        return !!(await db.query("DELETE FROM runtime_steps WHERE id=$1",[id])).rowCount;
      });},
      async saveStep(id:string,checkpoint:Payload,event?:Payload){return transaction(async db=>{
        const active=await lockRunningTaskWithCheckpoint(db,id);
        if(!active||!await owns(db,id,active.task_type==="operation"))return false;
        if((isRuntimeStep(checkpoint)||checkpoint.kind===workspaceDiscoveryStepKind)&&!await accountTaskActive(db,id))return false;
        await db.query("INSERT INTO runtime_steps VALUES($1,$2::jsonb,NULL) ON CONFLICT(id) DO UPDATE SET checkpoint=EXCLUDED.checkpoint",[id,JSON.stringify(checkpoint)]);
        const endedWait=isRuntimeActionDiscoveryWait(active.checkpoint)&&!isRuntimeActionDiscoveryWait(checkpoint);
        const progress=event??(endedWait?{runtimePhase:{phase:"resuming"}}:undefined);
        if(active.task_type==="operation"){
          const fact=readResearchProgressFact(event?.researchProgressFact);
          const focus=readResearchFocus(event?.researchFocus);
          if(fact||focus)await projectAgUiOperationResearchProgress(db,id,fact,focus);
        }else if(progress)await write(db,id,progress);
        return true;
      });},
      async cancelStep(id:string,cancellation:Payload,event?:Payload){return transaction(async db=>{
        // Finish both row-lock waits before reading account state on a fresh snapshot.
        const {rows:[task]}=await db.query<Pick<StoreTask,"task_type">>(
          "SELECT task_type FROM runtime_tasks WHERE id=$1 AND status='cancelled' FOR UPDATE",[id]);
        if(!task)return false;
        const {rows:[step]}=await db.query<{kind:string|null}>(
          "SELECT checkpoint->>'kind' AS kind FROM runtime_steps WHERE id=$1 AND ($2::boolean OR checkpoint->>'kind'=$3) FOR UPDATE",
          [id,task.task_type==="run",workspaceDiscoveryStepKind]);
        if(!step)return false;
        if(isRuntimeStep(step)||step.kind===workspaceDiscoveryStepKind){
          // Discovery admission may hold the account before locking this operation.
          if(accountsEnabled()&&!(await db.query(`SELECT 1 FROM account_resource_owners o JOIN account_accounts a ON a.id=o.account_id
            WHERE o.kind='task' AND o.id=$1 AND a.enabled FOR SHARE OF a SKIP LOCKED`,[id])).rowCount)return false;
        }else if(!await accountTaskActive(db,id))return false;
        const saved=(await db.query<{checkpoint:Payload}>(`UPDATE runtime_steps SET checkpoint=jsonb_set(checkpoint,'{cancellation}',COALESCE(checkpoint->'cancellation','{}'::jsonb)||$2::jsonb)
          WHERE id=$1 RETURNING checkpoint`,[id,JSON.stringify(cancellation)])).rows[0];
        if(!saved)return false;
        if(event&&task.task_type!=="operation")await write(db,id,cancellationReceipt(event));return true;
      });},
      async park(id:string,checkpoint:Payload,wakeAt:number,event?:Payload){return transaction(async db=>{
        const active=await lockRunningTaskWithCheckpoint(db,id);
        if(!active||!await owns(db,id,active.task_type==="operation"))return false;
        await db.query("INSERT INTO runtime_steps VALUES($1,$2::jsonb,$3) ON CONFLICT(id) DO UPDATE SET checkpoint=EXCLUDED.checkpoint,wake_at=EXCLUDED.wake_at",[id,JSON.stringify(checkpoint),wakeAt]);
        const now=Date.now();
        await db.query("UPDATE runtime_tasks SET updated=$2,lease_owner=NULL,lease_until=NULL WHERE id=$1",[id,now]);
        const wasWaiting=isRuntimeActionDiscoveryWait(active.checkpoint),waiting=isRuntimeActionDiscoveryWait(checkpoint);
        // Claiming a parked action only rechecks its durable operations. Keep the same public step.
        const enteredWait=waiting&&(!wasWaiting||active.checkpoint?.phase!==checkpoint.phase);
        const endedWait=wasWaiting&&!waiting;
        const progress=event??(enteredWait?{runtimePhase:{phase:"waiting-discovery",operation:"discover"}}
          :endedWait?{runtimePhase:{phase:"resuming"}}:undefined);
        if(progress)await write(db,id,progress,now);return true;
      });},
      async cancelledSteps(query?:CancelledStepQuery){const {rows}=await pool.query<{id:string;body:string;checkpoint:Payload}>(`SELECT t.id,
        CASE WHEN t.task_type='operation' THEN jsonb_build_object('runId',op.body->'runId','conversationId',op.body->'conversationId')::text
          ELSE t.body END AS body,s.checkpoint FROM runtime_steps s JOIN runtime_tasks t ON t.id=s.id
        LEFT JOIN runtime_operations op ON op.operation_id=t.id
        WHERE t.status='cancelled' AND (t.task_type='run' OR s.checkpoint->>'kind'=$1)
          ${accountsEnabled()?"AND EXISTS(SELECT 1 FROM account_resource_owners o JOIN account_accounts a ON a.id=o.account_id WHERE o.kind='task' AND o.id=t.id AND a.enabled)":""}
          AND ($3::bigint IS NULL OR s.checkpoint#>>'{cancellation,manualOnly}' IS DISTINCT FROM 'true')
          AND ((s.checkpoint->'cancellation'->>'reconciled') IS DISTINCT FROM 'true'
            OR ($3::bigint IS NOT NULL AND t.task_type='operation' AND s.checkpoint->>'kind'=$1
              AND op.body->>'type'='workspace-operation' AND op.body->>'operationId'=t.id::text
              AND op.body->>'kind' IN ('discover-materials','research-web')
              AND jsonb_typeof(op.body->'conversationId')='string'
              AND jsonb_typeof(s.checkpoint#>'{delegation,messageId}')='string'
              AND jsonb_typeof(s.checkpoint#>'{delegation,request}')='object'
              AND EXISTS (
                SELECT 1 FROM runtime_remote_stops r WHERE r.task_id=t.id
                  AND (r.state='pending' OR (r.state='unconfirmed' AND r.updated<=$3::bigint-${stopRecheckIntervalMs}))
                  AND to_jsonb(r.discovery_id)=COALESCE(
                    s.checkpoint#>'{delegation,binding,discoveryId}',s.checkpoint#>'{delegation,receipt,taskId}',
                    (SELECT c#>'{receipt,taskId}' FROM jsonb_array_elements(CASE
                       WHEN jsonb_typeof(s.checkpoint#>'{cancellation,checks}')='array'
                       THEN s.checkpoint#>'{cancellation,checks}' ELSE '[]'::jsonb END) AS saved(c)
                     WHERE c->>'messageId'=s.checkpoint#>>'{delegation,messageId}' LIMIT 1))))
            OR (s.checkpoint->>'kind'='runtime-turn-step.v1' AND EXISTS(
              SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.checkpoint->'delegations')='array'
                THEN s.checkpoint->'delegations' ELSE '[]'::jsonb END) AS d(e)
              WHERE (e->'v1Attempted'='true'::jsonb AND e->'v1Completed' IS DISTINCT FROM 'true'::jsonb)
                 OR (e->>'operation'='discover' AND NOT (e ? 'protocol') AND e->'reserved'='true'::jsonb
                   AND e->'v1Attempted' IS DISTINCT FROM 'true'::jsonb AND e->'submitted' IS DISTINCT FROM 'true'::jsonb
                   AND COALESCE(e->>'submissionAttempts','0')='0' AND e->>'binding' IS NULL AND e->>'receipt' IS NULL
                   AND e->>'owner' IS NULL AND e->>'request' IS NULL AND e->>'envelope' IS NULL))))
          AND ($2::text[] IS NULL OR s.checkpoint->>'kind'=ANY($2))
          AND ($3::bigint IS NULL OR (CASE WHEN jsonb_typeof(s.checkpoint#>'{cancellation,nextCheckAt}')='number'
            THEN (s.checkpoint#>>'{cancellation,nextCheckAt}')::numeric ELSE 0 END)<=$3)
        ORDER BY t.updated,t.id LIMIT 20`,[workspaceDiscoveryStepKind,query?.kinds??null,query?.checkAt??null]);
        return rows.map(row=>({id:row.id,body:JSON.parse(row.body),checkpoint:row.checkpoint}));},
    }:{}),
    async recoverInterrupted(){
      if(namespace==="runtime"){
        await transaction(async db=>{
          const {rows}=await db.query<{id:string;checkpoint:Payload|null;task_type:StoreTask["task_type"]}>(`WITH tick AS MATERIALIZED (SELECT ${taskLeaseNowSql} AS ms)
            SELECT t.id,s.checkpoint,t.task_type
            FROM runtime_tasks t LEFT JOIN runtime_steps s ON s.id=t.id LEFT JOIN runtime_operations o ON o.operation_id=t.id
            WHERE t.status='running' AND (t.lease_until IS NULL OR t.lease_until<=(SELECT ms FROM tick))
              ${accountsEnabled()?"AND EXISTS(SELECT 1 FROM account_resource_owners a JOIN account_accounts ac ON ac.id=a.account_id WHERE a.kind='task' AND a.id=t.id AND ac.enabled)":""}
              AND (t.lease_owner IS NOT NULL OR (o.suspended IS DISTINCT FROM true AND (s.wake_at IS NULL OR ($1 AND t.recovered_fence<t.lease_fence))))
            ORDER BY t.updated FOR UPDATE OF t SKIP LOCKED`,[firstRecovery]);
          for(const item of rows){
            if(item.checkpoint){
              await db.query("UPDATE runtime_tasks SET lease_owner=NULL,lease_until=NULL,recovered_fence=lease_fence WHERE id=$1",[item.id]);
              await db.query("UPDATE runtime_steps SET wake_at=LEAST(coalesce(wake_at,$2),$2) WHERE id=$1",[item.id,Date.now()]);
              if(item.task_type!=="operation")await write(db,item.id,{stepRecovered:true,
                ...(!await keepRuntimeWait(db,item.id,item.checkpoint)?{runtimePhase:{phase:"resuming"}}:{})});
            }else{
              const now=Date.now(),payload={error:"后台进程中断，原执行结果不确定；未重复启动。",code:"worker_interrupted",runtimePhase:{phase:"failed"}};
              await db.query("UPDATE runtime_tasks SET status='failed',updated=$2,lease_owner=NULL,lease_until=NULL WHERE id=$1",[item.id,now]);
              if(item.task_type!=="operation"){
                await finishAgUi(db,item.id,"failed",payload);
                await write(db,item.id,payload,now);
              }
            }
          }
        });firstRecovery=false;return;
      }
      const client=await pool.connect();
      try{
        const elected=await client.query("SELECT pg_try_advisory_lock($1::bigint) AS acquired",[lock]);
        if(!elected.rows[0].acquired)throw Error("同一任务库已有后台 worker。");
        const interrupted=await pool.query<{id:string}>(`SELECT id FROM ${tasks} WHERE status='running'`);
        for(const {id} of interrupted.rows){
          await finish(id,"failed",{
          error:"后台进程中断。已取得的结果仍可查看，请明确重试未完成的工作。",code:"worker_interrupted"});
        }
        client.on("error",()=>{
          console.error("OneEarth "+namespace+" worker lost its PostgreSQL lease");
          process.exit(1);
        });
        workerConnection=client;
      }catch(error){client.release(true);throw error;}
    },
    async events(id,after){
      const result=await pool.query<{seq:string;at:string;payload:Payload}>(`SELECT seq,at,payload FROM ${events}
        WHERE id=$1 AND seq>$2
        ${chat?"UNION ALL SELECT seq,at,payload FROM runtime_chat_events WHERE id=$1 AND seq>$2":""}
        ORDER BY seq LIMIT 128`,[id,after]);
      return result.rows.map(({seq,at,payload})=>({...payload,seq:Number(seq),at:Number(at),taskId:id}));
    },
    async close(){
      for(const lease of [...owned.values()]){
        await pool.query("UPDATE runtime_tasks SET lease_until=0 WHERE id=$1 AND lease_owner=$2 AND lease_fence=$3",[lease.id,lease.owner,lease.fence]).catch(()=>{});
        forgetTaskLease(owned,lease);
      }
      workerConnection?.release(true);chat?.release();await pool.end();
    },
  } satisfies TaskStore & {chat?: PostgresChatMessages};
  return store;
}
