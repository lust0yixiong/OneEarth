import {createHash,randomUUID} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {accountsEnabled} from "./account-ownership";
import {TaskConflict} from "./task-store";

// Preserve the existing relay ceiling for serialized JSON, including escaping
// and provider wrappers. The synthesis prompt itself still has its own 256 KiB cap.
const requestBytes=512*1024;
// Existing stage ceilings: 4 foreground decisions, 1 public body, 1 initial
// background decision, 8 evidence decisions, 1 answer, 3 repairs, 2 calculation steps.
const requestCount=4+1+1+8+1+3+2;
export const runtimeModelBudgetLimits={requestBytes,requestCount,totalBytes:requestCount*requestBytes};
export type ModelRequestKind="responses-api"|"responses-relay"|"cli-visible-input"|"claude-messages";
export type DirectActionPhase={sessionId:string;phase:number;budgetOwnerId:string};
export type ModelUsage={inputTokens:number;outputTokens:number};
export type ModelResponsesTerminalOutcome="provider-failed"|"provider-incomplete";
export type ModelHttpDelivery={state:"not-sent"}|{state:"unconfirmed"}|
 {state:"http-response";status:number;outcome:"rejected"|"incomplete"|"completed"|"completed-empty"|ModelResponsesTerminalOutcome};
export type ModelRequestReservation={authorizeDispatch?():Promise<void>;
 recordUsage:(usage:ModelUsage)=>Promise<void>;
 recordHttpDelivery?:(delivery:ModelHttpDelivery,usage?:ModelUsage)=>Promise<void>};
export type ReserveModelRequest=(body:Buffer,kind:ModelRequestKind)=>Promise<ModelRequestReservation|undefined>;

export function modelUsage(value:unknown):ModelUsage|undefined {
  if(!value||typeof value!=="object")return;
  const usage=value as {input_tokens?:number;output_tokens?:number;total_tokens?:number};
  const {input_tokens:inputTokens,output_tokens:outputTokens,total_tokens:total}=usage;
  if(typeof inputTokens!=="number"||typeof outputTokens!=="number"||!Number.isSafeInteger(inputTokens)||
    !Number.isSafeInteger(outputTokens)||!Number.isSafeInteger(total)||inputTokens<0||outputTokens<0||total!==inputTokens+outputTokens)return;
  return {inputTokens,outputTokens};
}

export function assertRuntimeModelRequestSize(bytes:number) {
  if(bytes>runtimeModelBudgetLimits.requestBytes)throw Error("本次模型请求超过完整输入字节预算，未发送。");
}

// Both the task store and the model capacity process can start first. Serialize
// their creation of the shared mapping under the same migration lock.
export const runtimeModelBudgetOwnersSchema=`
  SELECT pg_advisory_xact_lock(7142542);
  CREATE TABLE IF NOT EXISTS runtime_model_budget_owners (
    execution_task_id uuid PRIMARY KEY, owner_id uuid NOT NULL
  );
  CREATE TABLE IF NOT EXISTS runtime_model_budgets (
    task_id uuid PRIMARY KEY, requests integer NOT NULL, input_bytes integer NOT NULL
  );`;

export const runtimeModelBudgetSchema=runtimeModelBudgetOwnersSchema+`
  CREATE TABLE IF NOT EXISTS runtime_model_request_receipts (
    id uuid PRIMARY KEY, task_id uuid NOT NULL REFERENCES runtime_model_budgets(task_id),
    ordinal integer NOT NULL, transport text NOT NULL, input_bytes integer NOT NULL,
    input_sha256 text NOT NULL, reserved_at timestamptz NOT NULL DEFAULT now(),
    provider_input_tokens bigint, provider_output_tokens bigint, UNIQUE(task_id,ordinal)
  );
  ALTER TABLE runtime_model_request_receipts ADD COLUMN IF NOT EXISTS execution_task_id uuid;
  ALTER TABLE runtime_model_request_receipts ADD COLUMN IF NOT EXISTS http_delivery jsonb;
  ALTER TABLE runtime_model_request_receipts ADD COLUMN IF NOT EXISTS action_session_id uuid;
  ALTER TABLE runtime_model_request_receipts ADD COLUMN IF NOT EXISTS action_phase integer;
  CREATE UNIQUE INDEX IF NOT EXISTS runtime_model_request_receipts_action_phase
    ON runtime_model_request_receipts(action_session_id,action_phase) WHERE action_session_id IS NOT NULL;
`;

/** Attach an admitted operation task or continuation before it can dispatch.
 * A live or previously used independent task cannot be moved to a new ledger. */
export async function bindRuntimeModelBudgetOwner(db:PoolClient,executionId:string,ownerId:string) {
  const bound=await db.query(`INSERT INTO runtime_model_budget_owners AS binding(execution_task_id,owner_id)
    SELECT $1::uuid,$2::uuid WHERE $1::uuid=$2::uuid OR NOT EXISTS (SELECT 1 FROM runtime_model_budgets WHERE task_id=$1::uuid)
    ON CONFLICT(execution_task_id) DO UPDATE SET owner_id=binding.owner_id
    WHERE binding.owner_id=EXCLUDED.owner_id`,[executionId,ownerId]);
  if(!bound.rowCount)throw new TaskConflict("该执行已有不同的累计模型预算归属。");
}

type DispatchBinding={id:string;task_id:string;ordinal:number;account_id:string;workspace_id:string};
const dispatchDenied=()=>Error("原模型请求已不可派发。");

// A query-only facade cannot keep locks across the fresh audit snapshot.
async function withDispatchLocks<T>(pool:Pick<Pool,"query">,work:(db:PoolClient)=>Promise<T>):Promise<T>{
  const source:Pick<Pool,"query"> & Partial<Pick<Pool,"connect">> = pool;
  if(typeof source.connect!=="function")throw dispatchDenied();
  const db=await source.connect();
  let discard=false;
  try{
    if((await db.query("BEGIN ISOLATION LEVEL READ COMMITTED")).command!=="BEGIN")throw dispatchDenied();
    const value=await work(db);
    if((await db.query("COMMIT")).command!=="COMMIT")throw dispatchDenied();
    return value;
  }catch(error){
    try{await db.query("ROLLBACK");}catch{discard=true;}
    throw error;
  }finally{db.release(discard);}
}

// Called only after the account and slot locks have been acquired. A statement
// that waited on the account may have missed a committed disable in its snapshot.
// The writer serializes disables on that row before allocating the audit id.
async function dispatchEpoch(db:PoolClient,taskId:string,slot:number,owner:string,original:DispatchBinding){
  const result=await db.query<{disabled_id:string|null}>(`
    SELECT (SELECT max(id)::text FROM account_audit
            WHERE account_id=a.id AND action='account-disabled') AS disabled_id
    FROM account_resource_owners t
    JOIN account_workspaces w ON w.id=t.workspace_id AND w.account_id=t.account_id
    JOIN account_accounts a ON a.id=t.account_id AND a.enabled
    JOIN runtime_model_budget_owners b ON b.execution_task_id=t.id
    JOIN account_resource_owners root ON root.kind='task' AND root.id=b.owner_id
      AND root.account_id=t.account_id AND root.workspace_id=t.workspace_id
    JOIN runtime_model_slots l ON l.task_id=t.id
    WHERE t.kind='task' AND t.id=$1 AND l.slot=$2 AND l.owner=$3
      AND a.id=$4 AND w.id=$5 AND b.owner_id=$6
      AND l.lease_until>(extract(epoch FROM clock_timestamp())*1000)::bigint`,
    [taskId,slot,owner,original.account_id,original.workspace_id,original.task_id]);
  const epoch=result.rows[0]?.disabled_id;
  if(result.rowCount!==1||result.rows.length!==1||epoch!==null&&(typeof epoch!=="string"||!/^\d+$/.test(epoch)))throw dispatchDenied();
  return epoch;
}

/** Reserve exactly one dispatch or inspected CLI spawn. Unknown outcomes keep
 * their reservation. A recovered fold that reuses a result never dispatches. */
export async function reserveRuntimeModelRequest(pool:Pick<Pool,"query">,taskId:string,body:Buffer,kind:ModelRequestKind,lease:{slot:number;owner:string},action?:DirectActionPhase):Promise<ModelRequestReservation> {
  assertRuntimeModelRequestSize(body.length);
  if(action&&kind!=="responses-api"&&kind!=="claude-messages")throw Error("原阶段仅可绑定受控模型请求。");
  const id=randomUUID(),hash=createHash("sha256").update(body).digest("hex");
  // Both locking readers depend on the original task's account before taking
  // slot or phase locks. FOR SHARE conflicts with disableAccount's UPDATE.
  const scoped=accountsEnabled();
  const accountGate=scoped?`request_task AS MATERIALIZED (
      SELECT t.id,t.account_id,t.workspace_id FROM account_resource_owners t
      JOIN account_workspaces w ON w.id=t.workspace_id AND w.account_id=t.account_id
      JOIN account_accounts a ON a.id=t.account_id
      WHERE t.kind='task' AND t.id=$1 AND a.enabled
      FOR SHARE OF a
    ), `:"";
  const leaseClock="(extract(epoch FROM clock_timestamp())*1000)::bigint";
  // An empty request_task yields NULL. Sample the slot clock after the account wait.
  const leaseTime=scoped?`(SELECT ${leaseClock} FROM request_task)`:leaseClock;
  // A continuation may charge a different task. Check the actual conflict row,
  // including a binding that committed while this statement was waiting.
  const ledgerGate=scoped?`WHERE EXISTS(
        SELECT 1 FROM request_task t JOIN account_resource_owners root
          ON root.account_id=t.account_id AND root.workspace_id=t.workspace_id
        WHERE root.kind='task' AND root.id=binding.owner_id
      ) `:"";
  // Phase-bound dispatches are unique and must belong to the started call,
  // active delivery run and its original cumulative budget.
  const actionGate=action?`AND EXISTS(
    SELECT 1 FROM runtime_action_calls c JOIN runtime_action_sessions s ON s.session_id=c.session_id
    JOIN runtime_model_budget_owners b ON b.execution_task_id=s.active_run_id
    WHERE c.session_id=$10 AND c.phase=$11 AND c.state='started' AND c.decision IS NULL AND c.error IS NULL
      AND s.active_run_id=${scoped?"(SELECT id FROM request_task)":"$1"} AND b.owner_id=$12 AND s.binding->>'budgetOwnerId'=$12::uuid::text
      ${kind==="claude-messages"?`AND s.binding#>>'{adapter,id}'='claude-glm-structured'
        AND s.binding#>>'{adapter,revision}'='flash-structured.v12' AND s.binding#>>'{adapter,kind}'='claude'
        AND s.binding#>>'{config,executor}'='claude' AND s.binding#>>'{config,modelServiceId}'='zhipu'
        AND s.binding#>>'{config,model}'='glm-5.4' AND s.binding#>>'{config,provider}'='native'`
        :`AND s.binding#>>'{adapter,id}' IS DISTINCT FROM 'claude-glm-structured'`}
    FOR SHARE OF c,s)`:"";
  const lockedLease=`
    WITH ${accountGate}active_lease AS (
      SELECT 1 FROM runtime_model_slots WHERE slot=$8 AND owner=$9 AND task_id=$1
        AND lease_until>${leaseTime} FOR SHARE
    )`;
  const reserveSql=`${lockedLease}, execution_owner AS (
      INSERT INTO runtime_model_budget_owners AS binding(execution_task_id,owner_id)
      SELECT $1,$1 WHERE EXISTS(SELECT 1 FROM active_lease) ${actionGate}
      ON CONFLICT(execution_task_id) DO UPDATE SET owner_id=binding.owner_id ${ledgerGate}RETURNING owner_id
    ), reserved AS (
      INSERT INTO runtime_model_budgets AS budget(task_id,requests,input_bytes)
      SELECT owner_id,1,$2 FROM execution_owner
      ON CONFLICT(task_id) DO UPDATE SET requests=budget.requests+1,input_bytes=budget.input_bytes+EXCLUDED.input_bytes
      WHERE budget.requests<$3 AND budget.input_bytes+EXCLUDED.input_bytes<=$4
      RETURNING task_id,requests
    )
    INSERT INTO runtime_model_request_receipts(id,task_id,ordinal,transport,input_bytes,input_sha256,execution_task_id,action_session_id,action_phase)
    SELECT $5,task_id,requests,$6,$2,$7,$1,${action?"$10,$11":"NULL,NULL"} FROM reserved${scoped?`
    RETURNING id,task_id,ordinal,(SELECT account_id FROM request_task) AS account_id,
      (SELECT workspace_id FROM request_task) AS workspace_id`:""}`;
  const {slot,owner}=lease;
  const bytes=body.length;
  const tail=[id,kind,hash,slot,owner,...(action?[action.sessionId,action.phase,action.budgetOwnerId]:[])];
  const args=[taskId,bytes,runtimeModelBudgetLimits.requestCount,runtimeModelBudgetLimits.totalBytes,...tail];
  const unavailable=()=>Error("本轮累计模型预算不足或执行名额已失效，未发送请求。");
  let authorizeDispatch:ModelRequestReservation["authorizeDispatch"];
  let settled=false;
  if(!scoped){
    if(!(await pool.query(reserveSql,args)).rowCount)throw unavailable();
  }else{
    const {original,epoch}=await withDispatchLocks(pool,async db=>{
      const saved=await db.query<DispatchBinding>(reserveSql,args);
      if(!saved.rowCount)throw unavailable();
      const original=saved.rows[0];
      if(saved.rowCount!==1||saved.rows.length!==1||original?.id!==id||
        ![original.task_id,original.account_id,original.workspace_id].every(value=>typeof value==="string"&&value.length>0)||
        !Number.isSafeInteger(original.ordinal)||original.ordinal<1)throw dispatchDenied();
      return {original,epoch:await dispatchEpoch(db,taskId,slot,owner,original)};
    });
    // Consume synchronously, including when verification or COMMIT fails.
    let used=false;
    authorizeDispatch=async()=>{
      if(used)throw dispatchDenied();
      used=true;
      if(settled||!accountsEnabled())throw dispatchDenied();
      await withDispatchLocks(pool,async db=>{
        // Reuse the reservation locks and phase constraints without spending again.
        const locked=await db.query<Pick<DispatchBinding,"id"|"account_id"|"workspace_id">>(`${lockedLease}
          SELECT r.id,(SELECT account_id FROM request_task) AS account_id,
            (SELECT workspace_id FROM request_task) AS workspace_id
          FROM runtime_model_request_receipts r
          WHERE r.execution_task_id=$1 AND r.input_bytes=$2 AND r.task_id=$3 AND r.ordinal=$4
            AND r.id=$5 AND r.transport=$6 AND r.input_sha256=$7
            AND r.http_delivery IS NULL AND r.provider_input_tokens IS NULL AND r.provider_output_tokens IS NULL
            AND ${action?"r.action_session_id=$10 AND r.action_phase=$11":"r.action_session_id IS NULL AND r.action_phase IS NULL"}
            AND EXISTS(SELECT 1 FROM active_lease) ${actionGate}
          FOR SHARE OF r`,[taskId,bytes,original.task_id,original.ordinal,...tail]);
        if(locked.rowCount!==1||locked.rows.length!==1||locked.rows[0]?.id!==id||
          locked.rows[0].account_id!==original.account_id||locked.rows[0].workspace_id!==original.workspace_id||
          await dispatchEpoch(db,taskId,slot,owner,original)!==epoch)throw dispatchDenied();
      });
      if(settled||!accountsEnabled())throw dispatchDenied();
    };
  }
  return {
    ...(authorizeDispatch?{authorizeDispatch}:{}),
    async recordUsage(usage){
      settled=true;
      await pool.query(`UPDATE runtime_model_request_receipts SET provider_input_tokens=$2,provider_output_tokens=$3
        WHERE id=$1 AND provider_input_tokens IS NULL`,[id,usage.inputTokens,usage.outputTokens]);
    },
    async recordHttpDelivery(delivery,usage){
      settled=true;
      await pool.query(`UPDATE runtime_model_request_receipts SET http_delivery=$2,
        provider_input_tokens=COALESCE(provider_input_tokens,$3),provider_output_tokens=COALESCE(provider_output_tokens,$4)
        WHERE id=$1 AND http_delivery IS NULL`,[id,delivery,usage?.inputTokens??null,usage?.outputTokens??null]);
    },
  };
}
