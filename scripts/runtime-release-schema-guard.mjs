import {readFile} from "node:fs/promises";
import path from "node:path";

export async function runtimeOperationRunKey(database) {
  const {rows: [row]} = await database.query(`
    SELECT relation IS NOT NULL AS present, ARRAY(
      SELECT a.attname::text
      FROM pg_constraint AS c
      CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, position)
      JOIN pg_attribute AS a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
      WHERE c.conrelid = relation AND c.contype = 'p'
      ORDER BY k.position
    ) AS columns
    FROM (SELECT to_regclass('runtime_operation_runs') AS relation) AS schema_state`);
  if (!row.present) return "absent";
  if (row.columns.join(",") === "run_id") return "single";
  if (row.columns.join(",") === "run_id,operation_id") return "composite";
  throw new Error("无法确认运行操作关联表的主键，已停止启动切换。");
}

// Tables are resolved on the target runtime's search path. A hidden or
// duplicate relation, a view or filtered rows cannot prove a safe rollback.
async function runtimeTable(database, name) {
  const {rows} = await database.query(`
    SELECT pg_catalog.to_regclass($1::text)::oid::text AS relation, count(*)::int AS matches,
      bool_and(relkind='r' AND NOT relrowsecurity) AS readable,
      (SELECT jsonb_object_agg(a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod))
         FROM pg_catalog.pg_attribute a WHERE a.attrelid=pg_catalog.to_regclass($1::text)
           AND NOT a.attisdropped AND a.attname IN ('id','status','task_type','checkpoint','enabled',
             'operation_id','body','task_id','discovery_id','state','remote_state','updated')) AS fields
    FROM pg_catalog.pg_class WHERE relname=$1::text`, [name]);
  if (!Array.isArray(rows)) throw invalidCheckpoint();
  const state = rows[0];
  if (rows.length === 1 && state?.relation === null && state.matches === 0) return null;
  if (rows.length !== 1 || state?.matches !== 1 || state.readable !== true ||
      typeof state.relation !== "string" || !/^[1-9]\d*$/.test(state.relation)) {
    throw new Error("无法唯一定位普通委托运行时表，已停止启动切换。");
  }
  return state;
}

const invalidCheckpoint = () => new Error("无法核对普通委托检查点，已停止启动切换。");

async function needsOrdinaryDiscovery(database, tasks, steps) {
  if (steps === null) return {required:false, rescan:false};
  if (!tasks || tasks.relation === steps.relation || tasks.fields?.id !== "uuid" || steps.fields?.id !== "uuid" ||
      tasks.fields.status !== "text" || tasks.fields.task_type !== "text" || steps.fields.checkpoint !== "jsonb") {
    throw invalidCheckpoint();
  }

  // Do not export task bodies, grants, original envelopes or results to the manager.
  const {rows} = await database.query(`
    SELECT t.tableoid::text AS task_oid, s.tableoid::text AS step_oid, t.status, t.task_type,
      s.checkpoint->>'kind' AS kind,
      jsonb_typeof(s.checkpoint) AS shape,
      (NOT (s.checkpoint ? 'discoveryLog') OR
        (s.checkpoint#>>'{discoveryLog,runId}'=t.id::text AND
         jsonb_typeof(s.checkpoint#>'{discoveryLog,messages}')='array')) AS log_valid,
      jsonb_typeof(s.checkpoint->'discoveryLog') AS log_type,
      jsonb_typeof(s.checkpoint->'delegations') AS entries_type,
      jsonb_typeof(s.checkpoint->'cancellation') AS cancel_type,
      s.checkpoint#>'{cancellation,manualOnly}' AS manual,
      jsonb_typeof(s.checkpoint#>'{cancellation,manualOnly}') AS manual_type,
      CASE WHEN s.checkpoint#>'{cancellation,pendingV1}' IS NULL THEN 0
           ELSE jsonb_array_length(s.checkpoint#>'{cancellation,pendingV1}') END AS pending_v1,
      CASE WHEN s.checkpoint#>'{cancellation,pendingLegacy}' IS NULL THEN 0
           ELSE jsonb_array_length(s.checkpoint#>'{cancellation,pendingLegacy}') END AS pending_legacy,
      d.e->>'operation' AS operation, d.e->>'protocol' AS protocol,
      d.e ? 'protocol' AS tagged, d.e->'v1Attempted' AS attempted,
      d.e->'v1Completed' AS completed, d.e->'reserved' AS reserved,
      (d.e->'submitted' IS DISTINCT FROM 'true'::jsonb AND COALESCE(d.e->>'submissionAttempts','0')='0'
        AND d.e->>'binding' IS NULL AND d.e->>'receipt' IS NULL AND d.e->>'owner' IS NULL
        AND d.e->>'request' IS NULL AND d.e->>'envelope' IS NULL) AS no_a2a,
      d.e IS NOT NULL AS has_entry,
      (NOT (d.e ? 'submissionAttempts') OR (jsonb_typeof(d.e->'submissionAttempts')='number'
        AND d.e->>'submissionAttempts' ~ '^[0-9]+$') OR d.e IS NULL) AND
      NOT EXISTS (SELECT 1 FROM unnest(ARRAY['reserved','submitted','v1Attempted','v1Completed']) AS flags(flag)
        WHERE d.e ? flag AND jsonb_typeof(d.e->flag)<>'boolean') AS flags_valid
    FROM runtime_steps s FULL JOIN runtime_tasks t ON t.id=s.id
    LEFT JOIN LATERAL jsonb_array_elements(CASE WHEN s.checkpoint->>'kind'='runtime-turn-step.v1'
      AND t.task_type='run' AND t.status NOT IN ('complete','failed')
      THEN s.checkpoint->'delegations' ELSE '[]'::jsonb END) d(e) ON true
    WHERE s.tableoid::text<>$2 OR t.tableoid::text IS DISTINCT FROM $1 OR t.status IS NULL
       OR t.status NOT IN ('queued','running','complete','failed','cancelled')
       OR t.task_type IS NULL OR t.task_type NOT IN ('run','operation') OR t.id IS NULL
       OR (s.tableoid IS NOT NULL AND t.task_type='run' AND t.status NOT IN ('complete','failed')
         AND (jsonb_typeof(s.checkpoint->'kind') IS DISTINCT FROM 'string' OR s.checkpoint->>'kind'='runtime-turn-step.v1'))`,
    [tasks.relation,steps.relation]);
  if (!Array.isArray(rows)) throw invalidCheckpoint();
  let required = false, rescan = false;
  for (const row of rows) {
    if (row?.task_oid !== tasks.relation || row.step_oid !== steps.relation || row.task_type !== "run" ||
        !["queued","running","cancelled"].includes(row.status) || row.shape !== "object" ||
        row.kind !== "runtime-turn-step.v1" || row.entries_type !== "array" ||
        row.log_valid !== true || ![null,"object"].includes(row.log_type) || ![null,"object"].includes(row.cancel_type) ||
        !(row.manual_type === null && row.manual === null || row.manual_type === "boolean" && typeof row.manual === "boolean") ||
        typeof row.has_entry !== "boolean" || row.flags_valid !== true || typeof row.no_a2a !== "boolean" ||
        ![row.pending_v1,row.pending_legacy].every(n=>Number.isSafeInteger(n) && n>=0) ||
        row.has_entry && (!["discover","read"].includes(row.operation) ||
          typeof row.tagged !== "boolean" || (row.tagged ? !["a2a","v1"].includes(row.protocol) : row.protocol !== null) ||
          ![row.attempted,row.completed,row.reserved].every(v=>v===null || typeof v==="boolean"))) {
      throw invalidCheckpoint();
    }
    if (row.status !== "cancelled") {
      // Even a pre-protocol discover may be resubmitted by a legacy adapter.
      if (row.log_type === "object" || row.operation === "discover") required = true;
    } else {
      // Match cancelledSteps, including old false settlements. Never trust reconciled alone.
      const legacy = row.operation === "discover" && !row.tagged && row.reserved === true &&
        row.attempted !== true && row.no_a2a;
      // Even reconciled=true is revisited for these entries, unless manual-only.
      if (row.manual !== true && (row.attempted === true && row.completed !== true || legacy)) rescan = true;
      if (row.manual === true || row.pending_v1 || row.pending_legacy ||
          row.attempted === true && row.completed !== true || legacy) required = true;
    }
  }
  return {required, rescan};
}

const invalidCancellation = () => new Error("无法核对账号库的取消对账状态，已停止启动切换。");

// The only returned data are validation and responsibility flags, even for
// large ledgers. A positive match must not hide malformed rows elsewhere.
async function cancellationFacts(database, sql, relations) {
  const {rows} = await database.query(sql, relations);
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.valid !== true || typeof rows[0].needed !== "boolean")
    throw invalidCancellation();
  return rows[0];
}

async function needsCancelReconciliation(database, tasks, steps, rescan) {
  const accounts = await runtimeTable(database, "account_accounts");
  const idle = {needed:false, dispatch:false};
  if (!accounts) return idle;
  if (accounts.fields?.id !== "uuid" || accounts.fields.enabled !== "boolean") throw invalidCancellation();
  // Like postgresTaskStore startup, count disabled accounts too.
  const populated = await cancellationFacts(database, `
    SELECT count(*) FILTER (WHERE a.tableoid::text IS DISTINCT FROM $1 OR a.id IS NULL OR a.enabled IS NULL)=0 AS valid,
      count(*)>0 AS needed FROM account_accounts a`, [accounts.relation]);
  if (!populated.needed) return idle;

  const stops = await runtimeTable(database, "runtime_remote_stops");
  const operations = await runtimeTable(database, "runtime_operations");
  if (!tasks) {
    if (steps || stops || operations) throw invalidCancellation();
    return idle;
  }
  const tables = [accounts,tasks,steps,stops,operations].filter(Boolean);
  if (new Set(tables.map(table=>table.relation)).size !== tables.length ||
      tasks.fields?.id !== "uuid" || tasks.fields.status !== "text" || tasks.fields.task_type !== "text" ||
      steps && (steps.fields?.id !== "uuid" || steps.fields.checkpoint !== "jsonb") ||
      stops && (stops.fields?.task_id !== "uuid" || stops.fields.discovery_id !== "text" ||
        stops.fields.state !== "text" || stops.fields.remote_state !== "text" || stops.fields.updated !== "bigint") ||
      operations && (operations.fields?.operation_id !== "uuid" || operations.fields.body !== "jsonb"))
    throw invalidCancellation();

  // Both discover-materials and research-web can persist workspace-discovery-step.v1.
  const activeOperation = operations && await cancellationFacts(database, `
    SELECT count(*) FILTER (WHERE (o.tableoid::text=$1 AND t.tableoid::text=$2 AND t.task_type='operation'
        AND jsonb_typeof(o.body)='object' AND jsonb_typeof(o.body->'kind')='string'
        AND o.body->>'kind' ~ '^[a-zA-Z0-9_.-]{1,128}$') IS NOT TRUE)=0 AS valid,
      count(*) FILTER (WHERE t.status IN ('queued','running')
        AND o.body->>'kind' IN ('discover-materials','research-web'))>0 AS needed
    FROM runtime_operations o LEFT JOIN runtime_tasks t ON t.id=o.operation_id`, [operations.relation,tasks.relation]);

  // Check all three relations in one pass. FULL JOIN keeps orphan rows visible
  // and associates a due stop only with its own checkpoint. Absent tables
  // have already passed the visibility checks above.
  // A due stop bypasses the reconciled flag for an ordinary task. An operation
  // marker still needs its body from cancelledSteps. Observation workers
  // reconcile separately and never use the discovery dispatch hooks.
  const stepRows = steps ? "runtime_steps" :
    "(SELECT NULL::oid AS tableoid, NULL::uuid AS id, NULL::jsonb AS checkpoint WHERE false)";
  const stopRows = stops ? `(
    SELECT task_id,
      bool_and((tableoid::text=$3 AND discovery_id IS NOT NULL AND updated IS NOT NULL
        AND state IN ('pending','unconfirmed','confirmed')) IS TRUE) AS valid,
      bool_or(state IN ('pending','unconfirmed')) AS due,
      array_agg(discovery_id) FILTER (WHERE state='confirmed') AS confirmed
    FROM runtime_remote_stops GROUP BY task_id
  )` : "(SELECT NULL::uuid AS task_id, true AS valid, false AS due, NULL::text[] AS confirmed WHERE false)";
  const terminal = "('TASK_STATE_COMPLETED','TASK_STATE_FAILED','TASK_STATE_CANCELED','TASK_STATE_REJECTED')";
  const facts = await cancellationFacts(database, `
    SELECT count(*) FILTER (WHERE valid IS NOT TRUE)=0 AS valid,
      count(*) FILTER (WHERE due OR (is_run AND kind='runtime-turn-step.v1' AND stale AND automatic)
        OR (active AND (is_run OR kind='workspace-discovery-step.v1'))
        OR (pending AND (kind='workspace-discovery-step.v1'
          OR (is_run AND kind IN ('observation-check-step.v1','observation-research-step.v1'))
          OR (is_run AND kind='runtime-turn-step.v1' AND automatic))))>0 AS needed,
      count(*) FILTER (WHERE (active AND ((is_run AND (no_step OR kind='runtime-turn-step.v1'))
          OR kind='workspace-discovery-step.v1'))
        -- A pending stop on this workspace checkpoint outweighs a stale
        -- settlement marker even when the original delegation is missing.
        OR (due AND kind='workspace-discovery-step.v1')
        OR (can_dispatch AND (
          (pending AND automatic AND kind='workspace-discovery-step.v1')
          OR (is_run AND kind='runtime-turn-step.v1' AND (((pending OR stale) AND automatic) OR due)))))>0 AS dispatch_needed
    FROM (
      SELECT (t.tableoid::text=$1 AND t.id IS NOT NULL AND t.task_type IN ('run','operation')
        AND t.status IN ('queued','running','complete','failed','cancelled')
        AND (s.tableoid IS NULL OR (s.tableoid::text=$2 AND jsonb_typeof(s.checkpoint)='object'
          AND (NOT (s.checkpoint ? 'kind') OR jsonb_typeof(s.checkpoint->'kind')='string')
          AND (NOT (s.checkpoint ? 'cancellation') OR jsonb_typeof(s.checkpoint->'cancellation')='object')
          AND COALESCE(s.checkpoint#>'{cancellation,reconciled}','false'::jsonb) IN ('true','false','"true"','"false"')
          AND COALESCE(s.checkpoint#>'{cancellation,manualOnly}','false'::jsonb) IN ('true','false')))
        AND COALESCE(r.valid,true)) AS valid,
        t.task_type='run' AS is_run, t.status IN ('queued','running') AS active,
        s.tableoid IS NULL AS no_step, s.checkpoint->>'kind' AS kind,
        t.status='cancelled' AND s.checkpoint#>>'{cancellation,reconciled}' IS DISTINCT FROM 'true' AS pending,
        s.checkpoint#>>'{cancellation,manualOnly}' IS DISTINCT FROM 'true' AS automatic,
        t.status='cancelled' AND r.due AS due, entries.stale, entries.can_dispatch
      FROM runtime_tasks t FULL JOIN ${stepRows} s ON s.id=t.id FULL JOIN ${stopRows} r ON r.task_id=t.id
      -- A stale v1 entry can reopen its own task for a different A2A entry.
      -- Test initial delivery before applying the saved check, as in reconcileRuntimeStops.
      LEFT JOIN LATERAL (
        SELECT bool_or((e->'v1Attempted'='true'::jsonb AND e->'v1Completed' IS DISTINCT FROM 'true'::jsonb)
          OR (e->>'operation'='discover' AND NOT (e ? 'protocol') AND e->'reserved'='true'::jsonb
            AND e->'v1Attempted' IS DISTINCT FROM 'true'::jsonb AND e->'submitted' IS DISTINCT FROM 'true'::jsonb
            AND COALESCE(e->>'submissionAttempts','0')='0' AND e->>'binding' IS NULL AND e->>'receipt' IS NULL
            AND e->>'owner' IS NULL AND e->>'request' IS NULL AND e->>'envelope' IS NULL)) AS stale,
          bool_or((s.checkpoint->>'kind'='workspace-discovery-step.v1' OR
              (e->>'protocol' IS DISTINCT FROM 'v1' AND e->'v1Attempted' IS DISTINCT FROM 'true'::jsonb))
            AND (e->>'binding' IS NOT NULL OR e->>'receipt' IS NOT NULL OR e->'submitted'='true'::jsonb
              OR COALESCE(e->>'submissionAttempts','0')<>'0')
            AND COALESCE(saved.item->>'issue',e->>'issue') IS DISTINCT FROM 'conflict'
            AND array_position(r.confirmed,COALESCE(e#>>'{binding,discoveryId}',
              COALESCE(saved.item->'receipt',e->'receipt')->>'taskId')) IS NULL
            AND COALESCE(e#>>'{binding,state}','') NOT IN ${terminal}
            AND (COALESCE(saved.item->>'owner',e->>'owner') IS NULL OR
              COALESCE(COALESCE(saved.item->'receipt',e->'receipt')->>'state','') NOT IN ${terminal})
          ) AS can_dispatch
        FROM jsonb_array_elements(CASE
          WHEN t.status='cancelled' AND t.task_type='run' AND s.checkpoint->>'kind'='runtime-turn-step.v1'
            THEN s.checkpoint->'delegations'
          WHEN t.status='cancelled' AND s.checkpoint->>'kind'='workspace-discovery-step.v1'
            THEN jsonb_build_array(s.checkpoint->'delegation')
          ELSE '[]'::jsonb END) AS d(e)
        LEFT JOIN LATERAL (
          SELECT item FROM jsonb_array_elements(s.checkpoint#>'{cancellation,checks}') AS c(item)
          WHERE item->>'messageId'=e->>'messageId' LIMIT 1
        ) saved ON true
      ) entries ON true
    ) AS checks`, [tasks.relation,steps?.relation??null,...(stops?[stops.relation]:[])]);
  if (typeof facts.dispatch_needed !== "boolean" || (facts.dispatch_needed && !facts.needed))
    throw invalidCancellation();
  const operation = activeOperation?.needed === true;
  return {needed:rescan || operation || facts.needed, dispatch:operation || facts.dispatch_needed};
}

export async function requireRuntimeReleaseCompatibility(database, releaseDirectory) {
  // Resolve like the runtime. A hidden or ambiguous name is not proof of absence.
  const {rows: relations} = await database.query(`
    SELECT pg_catalog.to_regclass('runtime_advance_policy')::oid::text AS relation,
      (SELECT count(*)::int FROM pg_catalog.pg_class WHERE relname='runtime_advance_policy') AS matches`);
  const state = relations[0];
  if (relations.length !== 1 || !state) throw new Error("无法定位运行时推进策略。");
  let enforced = false;
  if (state.relation !== null || state.matches !== 0) {
    if (state.matches !== 1 || !state.relation) throw new Error("无法唯一定位运行时推进策略。");
    const {rows} = await database.query("SELECT singleton, enforced, tableoid::text AS relation FROM runtime_advance_policy");
    const policy = rows[0];
    if (rows.length !== 1 || policy?.relation !== state.relation ||
        policy.singleton !== true || typeof policy.enforced !== "boolean") {
      throw new Error("无法核对运行时推进策略，已停止启动切换。");
    }
    enforced = policy.enforced;
  }
  const composite = await runtimeOperationRunKey(database) === "composite";
  const tasks = await runtimeTable(database, "runtime_tasks");
  const steps = await runtimeTable(database, "runtime_steps");
  const {required:ordinary, rescan} = await needsOrdinaryDiscovery(database, tasks, steps);
  const {needed:cancellation, dispatch} = await needsCancelReconciliation(database, tasks, steps, rescan);
  if (!composite && !enforced && !ordinary && !cancellation && !dispatch) return;
  let compatibility;
  try {
    compatibility = JSON.parse(await readFile(path.join(releaseDirectory, "server/runtime-operation-run-key.json"), "utf8"));
  } catch (error) {
    if (error?.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
  }
  if (enforced && (!Object.hasOwn(compatibility ?? {}, "advancePolicy") ||
      compatibility.advancePolicy !== "runtime_advance_policy.v1")) {
    throw new Error("运行时库已收紧推进策略。请使用声明支持该策略的发布版本。");
  }
  if (ordinary && (!Object.hasOwn(compatibility ?? {}, "ordinaryDiscovery") ||
      compatibility.ordinaryDiscovery !== "runtime_ordinary_discovery.v1")) {
    throw new Error("运行时库有未完成或取消待核的普通发现委托。请使用支持原委托检查点和取消对账的发布版本。");
  }
  if (cancellation && (!Object.hasOwn(compatibility ?? {}, "cancelReconciliation") ||
      compatibility.cancelReconciliation !== "runtime_cancel_reconciliation.v1")) {
    throw new Error("账号库仍有任务可能需要取消对账。请使用声明支持该能力的发布版本。");
  }
  if (dispatch && (!Object.hasOwn(compatibility ?? {}, "cancelDispatchCheck") ||
      compatibility.cancelDispatchCheck !== "runtime_cancel_dispatch_check.v1")) {
    throw new Error("账号库仍有发现委托需要查停，请使用支持每次查停前复核账号状态的发布版本。");
  }
  if (!composite) return;
  const key = compatibility?.writeKey;
  if (!Array.isArray(key) || key.length !== 2 || key[0] !== "run_id" || key[1] !== "operation_id") {
    throw new Error("运行时库已使用复合操作主键。请使用声明支持该主键的发布版本保留和续接原任务。");
  }
}
