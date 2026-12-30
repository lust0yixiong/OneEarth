import {accountRequest} from "./account-ownership";
import {modelExecutionContext} from "./model-execution-context";

// Called in account mode only. An internal task can use its persisted owner;
// absence of both kinds of context is never permission to select a thread.
export function researchAncestorViewer(currentTaskId:string): [string,string,string] | [null,null,null] | undefined {
  const taskId=modelExecutionContext.getStore()?.taskId;
  if(taskId&&taskId.toLowerCase()!==currentTaskId.toLowerCase())return;
  const request=accountRequest.getStore();
  if(request){
    const {accountId,workspaceId}=request.principal;
    if(!accountId||!workspaceId||!request.sessionHash)return;
    return [accountId,workspaceId,request.sessionHash];
  }
  if(taskId)return [null,null,null];
}

/**
 * Append to WITH RECURSIVE. Arguments are parameter numbers, never values.
 * Bind thread, current run and the three researchAncestorViewer values.
 * research_lineage includes the anchor (depth 0), research_ancestors does not.
 * These are membership predicates. Keep all source-specific grants and filters.
 */
export function researchAncestorCtes(threadParam:number,runParam:number,accountParam:number,workspaceParam:number,sessionParam:number){
  const [thread,run,account,workspace,session]=[threadParam,runParam,accountParam,workspaceParam,sessionParam].map(n=>{
    if(!Number.isSafeInteger(n)||n<1)throw new Error("Invalid ancestor query parameter");
    return "$"+n;
  });
  // Admission event order constrains a proven edge, never supplies one.
  // Both event tables share one sequence; AG-UI events have their own.
  // Strict descent rules out cycles. If any link is missing or inconsistent,
  // the walk cannot reach a root and no partial prefix is exposed.
  return `
    research_owner AS (
      SELECT c.account_id,c.workspace_id,c.id AS thread_id
      FROM account_resource_owners c
      JOIN account_accounts ac ON ac.id=c.account_id AND ac.enabled
      JOIN account_workspaces w ON w.id=c.workspace_id AND w.account_id=c.account_id
      WHERE c.kind='conversation' AND c.id=(${thread}::text)::uuid AND (
        (${account}::uuid IS NULL AND ${workspace}::uuid IS NULL AND ${session}::text IS NULL)
        OR (c.account_id=${account} AND c.workspace_id=${workspace} AND EXISTS(
          SELECT 1 FROM account_sessions s WHERE s.hash=${session} AND s.account_id=c.account_id
          AND s.revoked_at IS NULL AND least(s.expires_at,s.active_until)>extract(epoch FROM statement_timestamp())*1000
        ))
      )
    ), research_claims AS MATERIALIZED (
      SELECT i.consumed_by AS child_id,count(*) AS claims,
        max(i.id::text) FILTER (WHERE i.resolution IN ('resolved','cancelled')
          AND p.thread_id=i.thread_id AND ch.thread_id=i.thread_id
          AND p.turn_id<>ch.turn_id AND p.id<>ch.id) AS parent_id
      FROM runtime_agui_interrupts i
      LEFT JOIN runtime_agui_runs ch ON ch.id=i.consumed_by
      LEFT JOIN runtime_agui_runs p ON p.id=i.id
      WHERE i.thread_id=(${thread}::text)::uuid AND i.consumed_by IS NOT NULL
      GROUP BY i.consumed_by
    ), research_nodes AS NOT MATERIALIZED (
      SELECT o.id,coalesce(t.status,m.status) AS status,
        least((SELECT min(e.seq) FROM runtime_chat_events e WHERE e.id=o.id),
              (SELECT min(e.seq) FROM runtime_events e WHERE e.id=o.id)) AS admitted,
        coalesce(ca.parent_task_id,prev.parent_id) AS parent_id
      FROM research_owner owner
      JOIN account_resource_owners o ON o.kind='task' AND o.account_id=owner.account_id AND o.workspace_id=owner.workspace_id
      LEFT JOIN runtime_chat_messages m ON m.id=o.id
      LEFT JOIN runtime_tasks t ON t.id=o.id
      LEFT JOIN runtime_agui_runs r ON r.id=o.id
      LEFT JOIN runtime_advance_acceptances j ON j.run_id=o.id
      LEFT JOIN runtime_clarification_answers ca ON ca.answer_id=o.id
      LEFT JOIN research_claims cl ON cl.child_id=o.id
      CROSS JOIN LATERAL (SELECT runtime_history_json(CASE WHEN m.id IS NULL THEN t.body ELSE m.body END) AS body) src
      CROSS JOIN LATERAL (SELECT CASE WHEN src.body->>'previousTaskId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        THEN (src.body->>'previousTaskId')::uuid END AS parent_id) prev
      WHERE src.body->>'conversationId'=owner.thread_id::text
        AND (t.id IS NULL OR t.task_type='run')
        AND (m.id IS NULL OR (m.status='handed_off' AND t.id IS NOT NULL AND runtime_history_json(t.body)=src.body)
             OR (m.status<>'handed_off' AND t.id IS NULL))
        AND (r.id IS NULL OR (r.thread_id=owner.thread_id AND lower(src.body->>'turnId')=r.turn_id::text
          AND r.terminal=(coalesce(t.status,m.status) IN ('complete','failed','cancelled'))))
        AND (j.run_id IS NULL OR (r.id IS NOT NULL AND j.thread_id=owner.thread_id
          AND j.account_id=owner.account_id AND j.workspace_id=owner.workspace_id))
        AND (NOT (src.body ? 'previousTaskId') OR prev.parent_id IS NOT NULL)
        AND (
          (ca.answer_id IS NULL AND cl.child_id IS NULL AND
           NOT (src.body ?| ARRAY['clarificationAnswer','clarificationReply','questionDecision']))
          -- A pre-AGUI reply has a unique ledger claim plus an explicit
          -- matching mirror, never just a previousTaskId or timestamp.
          OR (cl.child_id IS NULL AND ca.answer_id IS NOT NULL
            AND NOT EXISTS(SELECT 1 FROM runtime_agui_interrupts card
              WHERE card.id=ca.parent_task_id OR card.consumed_by=o.id)
            AND (prev.parent_id IS NULL OR prev.parent_id=ca.parent_task_id)
            AND src.body ?| ARRAY['clarificationAnswer','clarificationReply']
            AND NOT (src.body ? 'questionDecision')
            AND (NOT (src.body ? 'clarificationAnswer') OR lower(src.body#>>'{clarificationAnswer,parentTaskId}')=ca.parent_task_id::text)
            AND (NOT (src.body ? 'clarificationReply') OR lower(src.body#>>'{clarificationReply,parentTaskId}')=ca.parent_task_id::text))
          OR (cl.claims=1 AND cl.parent_id=ca.parent_task_id::text
            AND (prev.parent_id IS NULL OR prev.parent_id=ca.parent_task_id)
            AND (NOT (src.body ? 'clarificationAnswer') OR lower(src.body#>>'{clarificationAnswer,parentTaskId}')=cl.parent_id)
            AND (NOT (src.body ? 'clarificationReply') OR lower(src.body#>>'{clarificationReply,parentTaskId}')=cl.parent_id)
            AND (NOT (src.body ? 'questionDecision') OR lower(src.body#>>'{questionDecision,checkMessageId}')=cl.parent_id))
        )
    ), research_path(id,parent_id,admitted,depth) AS (
      SELECT n.id,n.parent_id,n.admitted,0 FROM research_nodes n
      WHERE n.id=${run}::uuid AND n.admitted IS NOT NULL
      UNION ALL
      SELECT parent.id,parent.parent_id,parent.admitted,child.depth+1
      FROM research_path child JOIN research_nodes parent ON parent.id=child.parent_id
      WHERE parent.status='complete' AND parent.admitted<child.admitted
    ), research_lineage AS (
      SELECT id,admitted,depth FROM research_path
      WHERE EXISTS(SELECT 1 FROM research_path root WHERE root.parent_id IS NULL)
    ), research_ancestors AS (
      SELECT id,admitted,depth FROM research_lineage WHERE depth>0
    )`;
}
