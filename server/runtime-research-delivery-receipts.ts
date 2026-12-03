import type {PoolClient} from "pg";
import type {ResearchDeliveryReceipt} from "../src/domain/research-delivery";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import type {ExecutorBinding} from "./runtime-action-domain";
import {TaskConflict} from "./task-store";

export async function bindResearchDeliveryReceipts(
  db: PoolClient,
  runId: string,
  turnId: string,
  binding: ExecutorBinding,
  receipts: readonly RuntimeActionReceipt[],
): Promise<ResearchDeliveryReceipt[]> {
  const refs = receipts.map(({operationId, stepId, capability, status}) => ({operationId, stepId, capability, status}));
  if (!refs.length) return [];
  if (new Set(refs.map(ref => ref.operationId)).size !== refs.length) {
    throw new TaskConflict("交付中的原操作回执重复。");
  }
  // A resumed session can retain operations admitted before the human reply.
  // Their original link and the same frozen session must both still exist.
  const {rows: [proof]} = await db.query<{count: number}>(`
    SELECT COUNT(*)::integer AS count
    FROM jsonb_to_recordset($1::jsonb) AS ref("operationId" text, "stepId" text, capability text, status text)
    JOIN runtime_action_admissions a ON a.operation_id::text=ref."operationId"
      AND a.conversation_id=$2::uuid AND a.context->'executorBinding'=$3::jsonb
      AND a.action->>'capability'=ref.capability
    JOIN runtime_operations o ON o.operation_id=a.operation_id AND o.body->>'conversationId'=($2::uuid)::text
      AND o.body#>>'{input,executorSessionId}'=$4
    JOIN runtime_tasks t ON t.id=o.operation_id AND t.status=ref.status
    WHERE EXISTS (
      SELECT 1 FROM runtime_operation_runs r WHERE r.operation_id=o.operation_id
      AND ((r.run_id=$5 AND r.turn_id=$6) OR (r.run_id=$7 AND r.turn_id=$8))
    )
    AND ref."stepId"=a.context->>'stepId'
    AND ref."stepId"=o.body#>>'{input,runtimeActionStepId}'
    AND (ref.status<>'complete' OR ref.capability NOT IN ('find_materials','research_web','query_catalogue') OR EXISTS (
      SELECT 1 FROM runtime_operation_steps s WHERE s.operation_id=o.operation_id AND s.step_id::text=ref."stepId"
        AND s.wait->>'kind'='service' AND s.state='received' AND s.receipt->'late'='false'::jsonb
        AND s.request_id::text=s.receipt->>'receiptId'
    ))
  `, [JSON.stringify(refs), binding.conversationId, JSON.stringify(binding), binding.sessionId,
    runId, turnId, binding.originRunId, binding.originTurnId]);
  if (proof.count !== refs.length) throw new TaskConflict("本轮终稿的原操作回执无法核对。");
  return refs;
}
