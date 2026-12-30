import {pendingConflict} from "./advance-pending";
import {createHmac,timingSafeEqual} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import type {Router} from "express";
import {accountRequest,accountsEnabled} from "./account-ownership";
import {AccountAccessError} from "./account-store";
import {AgUiInputError} from "./ag-ui-input";
import {workspaceIdPattern} from "../src/domain/workspace-research-state";
import {advanceConflict} from "./research-advance-policy";
import {inspectAdvanceHistory,type AdvanceHistoryRow} from "./research-advance-history";

export type AdvanceProof={version:string;token:string};
type Reader=Pool|PoolClient;
type Evidence=AdvanceHistoryRow & {closed:boolean;orderKey:string|null;consistent:boolean;tool:boolean;toolState:unknown};

// Retain acceptance even if a future cleanup removes the message. A missing
// source then blocks ordinary advancement instead of recreating a first turn.
export const advanceSchema=`
 CREATE TABLE IF NOT EXISTS runtime_advance_key (
   singleton boolean PRIMARY KEY CHECK(singleton), material text NOT NULL
 );
 INSERT INTO runtime_advance_key(singleton,material)
 VALUES(true,gen_random_uuid()::text||gen_random_uuid()::text) ON CONFLICT DO NOTHING;
 CREATE TABLE IF NOT EXISTS runtime_advance_acceptances (
   run_id uuid PRIMARY KEY, thread_id uuid NOT NULL, account_id uuid NOT NULL,
   workspace_id uuid NOT NULL, fingerprint_version smallint NOT NULL CHECK(fingerprint_version IN (1,2))
 );
 CREATE INDEX IF NOT EXISTS runtime_advance_thread ON runtime_advance_acceptances(thread_id);
 CREATE INDEX IF NOT EXISTS runtime_advance_agui_thread ON runtime_agui_runs(thread_id);
`;

export async function recordAdvanceAdmission(db:PoolClient,thread:string,id:string,v:1|2){
 if(!accountsEnabled())return;
 const saved=await db.query(`INSERT INTO runtime_advance_acceptances
  (run_id,thread_id,account_id,workspace_id,fingerprint_version)
  SELECT $1,$2,t.account_id,t.workspace_id,$3 FROM account_resource_owners t
  JOIN account_resource_owners c USING(account_id,workspace_id)
  WHERE t.kind='task' AND t.id=$1 AND c.kind='conversation' AND c.id=$2`,[id,thread,v]);
 if(saved.rowCount!==1)throw new AccountAccessError(404);
}

// GET /advance only. This can explain a busy Chat, never a writable head.
// The operation has its own queue identity and must not become a history row.
const directHandoffSql=`
           OR (m.status='handed_off' AND t.id IS NULL AND m.terminal IS NULL
             AND j.run_id IS NOT NULL AND r.terminal IS FALSE AND r.workspace_call IS NULL
             AND NOT EXISTS (SELECT 1 FROM runtime_executor_loop_cycles WHERE run_id=i.id)
             AND NOT EXISTS (SELECT 1 FROM runtime_action_sessions WHERE active_run_id=i.id)
             AND NOT EXISTS (SELECT 1 FROM runtime_agui_interrupts WHERE id=i.id)
             AND (SELECT count(*)=1 AND bool_and(e.event @> jsonb_build_object(
                    'type','RUN_STARTED','threadId',r.thread_id,'runId',i.id))
                  FROM runtime_agui_events e WHERE e.run_id=i.id
                    AND e.event->>'type' IN ('RUN_STARTED','RUN_FINISHED','RUN_ERROR'))
             AND EXISTS (
               SELECT 1 FROM runtime_operation_runs b
               JOIN runtime_operations op ON op.operation_id=b.operation_id
               JOIN runtime_tasks q ON q.id=op.operation_id AND q.task_type='operation'
               JOIN account_resource_owners u ON u.kind='task' AND u.id=q.id
               JOIN runtime_steps cp ON cp.id=q.id
               JOIN runtime_operation_steps first_step ON first_step.operation_id=q.id AND first_step.ordinal=1
               JOIN runtime_operation_steps st ON st.operation_id=q.id
               WHERE b.run_id=i.id AND b.turn_id=r.turn_id AND b.ordinal=1
                 AND q.id<>i.id AND q.id<>r.turn_id AND u.account_id=$2 AND u.workspace_id=$3
                 AND NOT EXISTS (SELECT 1 FROM runtime_operation_runs other
                   WHERE other.run_id=i.id AND other.operation_id<>q.id)
                 AND NOT EXISTS (SELECT 1 FROM runtime_operation_runs other
                   WHERE other.operation_id=q.id AND other.run_id<>i.id)
                 AND NOT EXISTS (SELECT 1 FROM runtime_chat_messages other WHERE other.id=q.id)
                 AND NOT EXISTS (SELECT 1 FROM runtime_advance_acceptances other WHERE other.run_id=q.id)
                 AND q.status='running' AND op.result IS NULL
                 AND runtime_history_json(q.body)=jsonb_build_object('type','workspace-operation','operationId',q.id)
                 AND op.body @> jsonb_build_object('type','workspace-operation','operationId',q.id,'conversationId',r.thread_id)
                 AND jsonb_typeof(op.body->'input')='object'
                 AND NOT ((op.body->'input') ?| ARRAY['executorLoop','executorCycle','executorCallId','executorSessionId',
                   'executorCompletion','executorCancelScope','executorAction','executionRunId','executionTurnId'])
                 AND first_step.wait=op.admission_wait AND first_step.wait->>'stepId'=first_step.step_id::text
                 AND op.admission_checkpoint->>'stepId'=first_step.step_id::text
                 AND st.wait->>'stepId'=st.step_id::text AND jsonb_typeof(st.wait->'expiresAt')='number'
                 AND jsonb_typeof(cp.checkpoint)='object'
                 AND (NOT (cp.checkpoint ? 'stepId') OR cp.checkpoint->>'stepId'=st.step_id::text)
                 AND NOT EXISTS (SELECT 1 FROM runtime_operation_steps other WHERE other.operation_id=q.id
                   AND other.step_id<>st.step_id AND (other.state<>'received' OR other.ordinal>=st.ordinal OR other.ordinal<1
                     OR other.receipt->'late' IS DISTINCT FROM 'false'::jsonb))
                 -- A receipt clears the pointer before the Chat projection. Neither
                 -- a wake deadline nor a worker lease is the business ending.
                 AND ((op.current_step_id=st.step_id AND st.state='waiting' AND st.receipt IS NULL)
                   OR (op.current_step_id IS NULL AND (
                     (st.state='expired' AND st.receipt IS NULL)
                     OR (st.state IN ('received','expired') AND NOT op.suspended
                       AND st.receipt->'late'=to_jsonb(st.state='expired')
                       AND (st.receipt->'receivedAt'>=st.wait->'expiresAt')=(st.state='expired')
                       AND jsonb_typeof(st.receipt->'receivedAt')='number'
                       AND jsonb_typeof(st.receipt->'payload')='object'
                       AND st.receipt->>'receiptId'=CASE WHEN st.wait->>'kind'='browser'
                         THEN st.step_id::text ELSE st.request_id::text END))))
                 AND (
                   (m.handoff=jsonb_build_object('kind','workspace-discovery','operationId',q.id)
                    AND op.body->>'kind'='discover-materials' AND st.ordinal=1
                    AND st.wait->>'kind'='service' AND st.wait#>>'{request,capability}'='discover-materials'
                    AND op.body#>>'{input,runtimeActionStepId}'=st.step_id::text
                    AND EXISTS (
                      SELECT 1 FROM runtime_workspace_research_actions a
                      JOIN runtime_action_admissions adm ON adm.conversation_id=a.conversation_id
                        AND adm.identity='ui:'||a.conversation_id::text||':'||a.action_id::text
                      WHERE adm.operation_id=q.id AND adm.action->>'capability'='find_materials'
                        AND adm.confirmation->>'kind'='explicit-ui'
                        AND adm.context @> jsonb_build_object('operationId',q.id,'stepId',st.step_id,
                          'conversationId',r.thread_id,'actionId',a.action_id)
                        AND adm.action=op.body#>'{input,runtimeAction}' AND adm.digest=op.body#>>'{input,runtimeActionDigest}'
                        AND adm.context->>'accessHash'=op.body#>>'{input,accessHash}'
                        AND adm.identity=op.body#>>'{input,runtimeActionIdentity}'
                        AND a.conversation_id=r.thread_id AND a.action_id::text=op.body#>>'{input,actionId}'
                        AND a.decision=jsonb_build_object('operationId',q.id,'actionId',a.action_id,
                          'conversationId',r.thread_id,'status','queued')
                        AND ((a.origin=jsonb_build_object('source','chat','runId',i.id,'turnId',r.turn_id)
                              AND op.body @> jsonb_build_object('runId',i.id,'turnId',r.turn_id))
                          OR (a.origin='{"source":"workspace"}'::jsonb AND NOT (op.body ?| ARRAY['runId','turnId'])))))
                   OR (m.handoff IS NULL AND op.body->>'kind'='workspace-map'
                    AND op.body @> jsonb_build_object('runId',i.id,'turnId',r.turn_id)
                    AND op.body#>'{input,body}'=runtime_history_json(m.body)
                    AND NOT EXISTS (SELECT 1 FROM runtime_action_admissions adm WHERE adm.operation_id=q.id)
                    AND r.workspace_action_effect @> jsonb_build_object('operationId',q.id,'runId',i.id,
                      'conversationId',r.thread_id,'turnId',r.turn_id)
                    AND first_step.request_id IS NULL AND first_step.wait->>'kind'='browser'
                    AND first_step.wait->>'owner' ~ '^[0-9a-f]{64}$'
                    AND first_step.wait->>'owner'=op.body#>>'{input,pageHash}'
                    AND first_step.wait#>>'{request,command,kind}' IN ('flight','catalogue-presentation')
                    AND (st.ordinal=1 OR (first_step.wait#>>'{request,command,kind}'='flight'
                      AND first_step.receipt#>>'{payload,kind}'='flight' AND first_step.receipt->>'receiptId'=first_step.step_id::text
                      AND first_step.receipt#>>'{payload,flight,state}'='arrived'
                      AND EXISTS (SELECT 1 FROM runtime_operation_steps service
                        WHERE service.operation_id=q.id AND service.ordinal=2 AND service.wait->>'kind'='service'
                          AND service.wait->>'stepId'=service.step_id::text
                          AND service.wait#>'{request,flight}'=first_step.receipt#>'{payload,flight}'
                          AND (st.ordinal=2 OR (st.ordinal=3 AND st.wait#>>'{request,command,kind}'='catalogue-presentation'
                            AND service.receipt->>'receiptId'=service.request_id::text)))))
                    AND ((st.ordinal=2 AND st.wait->>'kind'='service') OR (
                      st.ordinal IN (1,3) AND st.wait->>'kind'='browser' AND st.request_id IS NULL
                      AND st.wait->>'owner'=op.body#>>'{input,pageHash}'
                      AND (st.receipt IS NULL OR st.receipt#>>'{payload,kind}'=st.wait#>>'{request,command,kind}')))
                    AND r.workspace_action_effects @> jsonb_build_array(jsonb_build_object(
                      'runId',i.id,'turnId',r.turn_id,'conversationId',r.thread_id,'operationId',q.id,
                      'stepId',first_step.step_id,'effectId',first_step.step_id,'actionId',q.id,
                      'kind',first_step.wait#>>'{request,command,kind}')))
                 )))`;

// One statement gives GET a coherent snapshot without locking or claiming a
// conversation. On POST it runs inside Chat's admission transaction, after X/Y.
// The queue and Chat event sequences share one sequence; AG-UI events do not.
const snapshotSql=(mode:"strict"|"advance-read")=>`
 WITH ids AS (
   SELECT id FROM runtime_chat_messages WHERE runtime_history_json(body)->>'conversationId'=($1::uuid)::text
   UNION SELECT id FROM runtime_tasks WHERE task_type='run' AND runtime_history_json(body)->>'conversationId'=($1::uuid)::text
   UNION SELECT id FROM runtime_agui_runs WHERE thread_id=$1
   UNION SELECT run_id FROM runtime_advance_acceptances WHERE thread_id=$1
 ), latest AS (
   SELECT id FROM runtime_agui_interrupts WHERE thread_id=$1 AND operation_id IS NULL ORDER BY ordinal DESC LIMIT 1
 ), history AS (
  SELECT i.id,coalesce(runtime_history_json(m.body),runtime_history_json(t.body)) AS body,
    CASE WHEN m.status='handed_off' THEN coalesce(t.status,CASE WHEN NOT r.terminal THEN 'running' END)
         ELSE coalesce(m.status,t.status) END AS status,
    least((SELECT min(seq) FROM runtime_chat_events WHERE id=i.id),
          (SELECT min(seq) FROM runtime_events WHERE id=i.id)) AS first_seq,
    (ow.account_id=$2 AND ow.workspace_id=$3
      AND (j.run_id IS NULL OR (j.account_id=$2 AND j.workspace_id=$3))) AS owned,
    ((m.id IS NOT NULL OR t.id IS NOT NULL)
      AND (r.id IS NULL OR (r.thread_id=$1 AND lower(runtime_history_json(m.body)->>'turnId')=r.turn_id::text))
      AND (t.id IS NULL OR (t.task_type='run' AND runtime_history_json(t.body)->>'conversationId'=($1::uuid)::text))
      AND (m.id IS NULL OR (m.status='handed_off' AND t.id IS NOT NULL AND runtime_history_json(t.body)=runtime_history_json(m.body))${mode==="advance-read"?directHandoffSql:""}
           OR (m.status<>'handed_off' AND t.id IS NULL))
      AND (j.run_id IS NULL OR (j.thread_id=$1 AND r.id IS NOT NULL))) AS consistent,
    r.terminal,
    coalesce(r.terminal AND r.workspace_call IS NOT NULL AND r.workspace_consumed_by IS NULL,false) AS tool,
    CASE WHEN r.workspace_call IS NOT NULL AND r.workspace_consumed_by IS NULL
      THEN jsonb_build_array(r.workspace_call,r.workspace_result,receipt.receipt) END AS tool_state,
    EXISTS(SELECT 1 FROM runtime_agui_interrupts x
        WHERE x.id=i.id AND x.consumed_by IS NULL AND (x.id IN (SELECT id FROM latest)
          OR EXISTS (SELECT 1 FROM runtime_operations op JOIN runtime_operation_steps st
            ON st.operation_id=op.operation_id AND st.step_id=op.current_step_id
            WHERE op.operation_id=x.operation_id AND st.step_id=x.operation_step_id AND st.state='waiting'))) AS pending,
    ca.parent_task_id AS answer_parent,
    EXISTS(SELECT 1 FROM runtime_agui_interrupts card
       WHERE card.id=ca.parent_task_id OR card.consumed_by=i.id) AS has_card,
    (SELECT array_agg(parent.id) FROM runtime_agui_interrupts x
       JOIN runtime_clarification_answers ca ON ca.parent_task_id=x.id AND ca.answer_id=x.consumed_by
       JOIN runtime_agui_runs parent ON parent.id=x.id AND parent.thread_id=x.thread_id
       WHERE x.consumed_by=i.id AND x.thread_id=$1 AND x.resolution IN ('resolved','cancelled')
         AND r.turn_id<>parent.turn_id AND parent.id<>i.id) AS claim
  FROM ids i LEFT JOIN runtime_chat_messages m ON m.id=i.id
   LEFT JOIN runtime_tasks t ON t.id=i.id
   LEFT JOIN runtime_agui_runs r ON r.id=i.id
   LEFT JOIN runtime_clarification_answers ca ON ca.answer_id=i.id
   LEFT JOIN runtime_workspace_receipts receipt ON receipt.task_id=i.id
   LEFT JOIN runtime_advance_acceptances j ON j.run_id=i.id
   LEFT JOIN account_resource_owners ow ON ow.kind='task' AND ow.id=i.id
 )
 SELECT k.material,coalesce(s.revision,0)::text revision,s.action_id,
  coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'status',status,
    'owned',owned,'tool',tool,'toolState',tool_state,'consistent',consistent AND body->>'conversationId'=($1::uuid)::text AND first_seq IS NOT NULL
      AND (terminal IS NULL OR terminal=(status IN ('complete','failed','cancelled')))
      AND coalesce(cardinality(claim),0)<=1
      AND (NOT (body ? 'previousTaskId') OR (body->>'previousTaskId') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
      AND (NOT has_card OR (answer_parent IS NOT NULL AND claim[1]=answer_parent))
      AND (answer_parent IS NULL OR has_card OR body ?| ARRAY['clarificationAnswer','clarificationReply'])
      AND (answer_parent IS NULL OR NOT (body ? 'previousTaskId') OR lower(body->>'previousTaskId')=answer_parent::text)
      AND (NOT (body ? 'clarificationReply') OR lower(body#>>'{clarificationReply,parentTaskId}')=answer_parent::text)
      AND (NOT (body ? 'clarificationAnswer') OR lower(body#>>'{clarificationAnswer,parentTaskId}')=answer_parent::text)
      AND (NOT (body ? 'questionDecision') OR (has_card AND lower(body#>>'{questionDecision,checkMessageId}')=answer_parent::text)),
    'parent',coalesce(answer_parent::text,body->>'previousTaskId'),'pending',pending,
    'closed',status IN ('complete','failed','cancelled'),'orderKey',first_seq::text)
    ORDER BY first_seq,id) FROM history),'[]'::jsonb) AS rows
 FROM account_resource_owners c JOIN account_accounts a ON c.account_id=a.id AND a.enabled
 JOIN account_workspaces w ON w.account_id=c.account_id AND w.id=c.workspace_id
 JOIN account_sessions se ON se.account_id=a.id AND se.hash=$4 AND se.revoked_at IS NULL
   AND se.expires_at>$5 AND se.active_until>$5
 CROSS JOIN runtime_advance_key k
 LEFT JOIN runtime_workspace_research_states s ON s.conversation_id=c.id
 WHERE c.kind='conversation' AND c.id=$1 AND c.account_id=$2 AND c.workspace_id=$3 AND k.singleton`;

async function snapshot(db:Reader,thread:string,mode:"strict"|"advance-read"="strict"){
 const request=accountRequest.getStore();
 if(!accountsEnabled()||!request)throw new AccountAccessError(404);
 const {accountId,workspaceId}=request.principal;
 const {rows:[row]}=await db.query<{material:string;revision:string;action_id:string|null;rows:Evidence[]}>(
   snapshotSql(mode),[thread,accountId,workspaceId,request.sessionHash,Date.now()]);
 if(!row)throw new AccountAccessError(404);
 const {rows}=row,scopeRevision=Number(row.revision);
 if(rows.some(row=>row.owned!==true))throw new AccountAccessError(404);
 const facts={...inspectAdvanceHistory(rows),scopeRevision,everAccepted:rows.length!==0};
 if(rows.some(x=>x.consistent!==true)||!Number.isSafeInteger(scopeRevision)||scopeRevision<0||new Set(rows.map(x=>x.orderKey)).size!==rows.length)facts.blocked=true;
 // A failed or cancelled attempt still consumes its baseline. Only terminal
 // transitions and scope revisions add increments; handoff alone stays active.
 const version=(BigInt(rows.length)+BigInt(rows.filter(x=>x.closed).length)+BigInt(row.revision)).toString();
 const stamp=JSON.stringify([2,accountId,workspaceId,request.sessionHash,thread,version,row.revision,row.action_id,
   rows.map(x=>[x.id,x.parent,x.status,x.pending,x.orderKey,...(x.tool?[x.toolState]:[])])]);
 const token=(bucket:number)=>createHmac("sha256",row.material).update(stamp).update("/"+bucket).digest();
 const pendingRuns=rows.filter(x=>x.tool).map(x=>x.id);
 // Only a fully linear history allows a new ordinary claim. A failed or
 // cancelled attempt is never a source of workspace tool results.
 const allowedRuns=new Set(rows.filter(x=>x.status==="complete").map(x=>x.id));
 const protectedRuns=rows.filter(x=>x.pending||x.tool||!x.closed||x.id===facts.effectiveParent).map(x=>x.id);
 return {facts,version,token,pendingRuns,allowedRuns,protectedRuns,cards:new Set(rows.filter(x=>x.pending).map(x=>x.id))};
}

/** Leave lookups of a specific archived run available. An ambiguous thread
 * cannot supply a current head, a shared scope, or a claim to someone else's card. */
export async function readableLinearHead(db:Reader,thread:string){
 const {facts}=await snapshot(db,thread);
 if(facts.blocked)throw new AgUiInputError("原会话分支无法唯一核对，仅可按原号查看。",409,"ADVANCE_READ_ONLY");
 return facts.effectiveParent??undefined;
}

export async function checkLegacyBranch(db:Reader,thread:string,card?:string,replies:string[]=[]){
 if(!accountsEnabled())return;
 const {facts,allowedRuns,pendingRuns,cards}=await snapshot(db,thread);
 if(facts.blocked || (card&&(!allowedRuns.has(card)||!cards.has(card))))
  throw new AgUiInputError("请按原分支核对已保存的运行。",409,"ADVANCE_READ_ONLY");
 const conflict=pendingConflict(pendingRuns,replies,allowedRuns);
 if(conflict)throw new AgUiInputError("请核对原工作台待办。",409,conflict);
}

const windowId=()=>Math.floor(Date.now()/300000);
export async function checkAdvanceProof(db:Reader,thread:string,proof:AdvanceProof,previousTaskId?:string,seenScopeRevision?:number,replyRunIds:string[]=[]){
 const {facts,version,token,pendingRuns,allowedRuns}=await snapshot(db,thread);
 const supplied=Buffer.from(proof.token,"hex"),bucket=windowId();
 const proofMatches=version===proof.version&&supplied.length===32&&
  (timingSafeEqual(token(bucket),supplied)||timingSafeEqual(token(bucket-1),supplied));
 // A bad or expired proof reveals no other actor or pending run. The signed
 // snapshot also binds scope; any explicit scope must agree independently.
 const conflict=proofMatches?advanceConflict(facts,{proofMatches,previousTaskId,seenScopeRevision})??pendingConflict(pendingRuns,replyRunIds,allowedRuns):"ADVANCE_STALE";
 if(conflict)throw new AgUiInputError("研究状态已变化或暂不可推进，请重新核对原会话。",409,conflict);
}

export function researchAdvanceRoutes(router:Router,pool:Pool,canRead:(id:string,thread:string,req:import("express").Request)=>Promise<boolean>){
 router.get("/api/workspaces/:conversationId/advance",async(req,res)=>{
  const id=String(req.params.conversationId);
  res.set("Cache-Control","private, no-store");
  if(!workspaceIdPattern.test(id)||id!==id.toLowerCase()){res.sendStatus(404);return;}
  try{
   const {facts,version,token,protectedRuns,pendingRuns,allowedRuns}=await snapshot(pool,id,req.method==="GET"?"advance-read":"strict");
   for(const run of protectedRuns)if(!await canRead(run,id,req)){res.sendStatus(404);return;}
   if(facts.blocked||pendingConflict(pendingRuns,pendingRuns,allowedRuns)){res.status(409).json({code:"ADVANCE_READ_ONLY"});return;}
   if(facts.active||facts.pending){res.status(409).json({code:facts.active?"ADVANCE_ACTIVE":"ADVANCE_PENDING"});return;}
   res.json({identityVersion:2,advanceProof:{version,token:token(windowId()).toString("hex")},
    effectiveParent:facts.effectiveParent,scopeRevision:facts.scopeRevision,
    ...(pendingRuns.length?{pendingWorkspaceToolCallIds:pendingRuns.map(run=>"workspace:"+run)}:{})});
  }catch(error){res.sendStatus(error instanceof AccountAccessError?404:503);}
 });
}
