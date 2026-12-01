import {readAgUiInterrupt} from "./postgres-ag-ui-interrupt";
import {isDeepStrictEqual} from "node:util";
import type {PoolClient} from "pg";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {RuntimeOperationsStore} from "./runtime-operations";
import type {AgUiResume} from "./ag-ui-interrupt";
import {AgUiInputError} from "./ag-ui-input";
import {TaskConflict} from "./task-store";
import {readExecutorAuthority,equalExecutorKey} from "./executor-run-authority";
import {lockWorkspaceResearchState,WorkspaceResearchConflict} from "./workspace-research-state";
import type {ExecutorLoopClarification} from "./executor-loop-contract";

/** The existing product call is the authoritative question record. No second
 * question queue or browser-provided permission snapshot is introduced. */
async function original(db:PoolClient,parentRunId:string){
 if(!(await db.query("SELECT to_regclass('runtime_product_executor_calls') AS present")).rows[0]?.present)return;
 const row=(await db.query<{invocation_id:string;decision:ExecutorLoopClarification;identity:{config:RuntimeTurnInput["config"];authorized?:RuntimeTurnInput["serverExecutorInput"];query:string;clarification?:{originalQuestion:string;question:string;answer:string}};body:RuntimeTurnInput|string;prompt:unknown;consumed_by:string|null;resolution:string|null}>(`
  SELECT c.invocation_id,c.decision,s.identity,m.body,i.prompt,i.consumed_by,i.resolution
  FROM runtime_product_executor_calls c JOIN runtime_product_executor_sessions s ON s.run_id=c.run_id
  JOIN runtime_chat_messages m ON m.id=c.run_id JOIN runtime_agui_interrupts i ON i.id=c.run_id
  WHERE c.run_id=$1 AND c.decision->>'kind'='clarify' AND c.outcome=c.decision
   AND m.status IN ('complete','handed_off') ORDER BY CASE WHEN c.invocation_id='start' THEN -1 ELSE split_part(c.invocation_id,':',3)::int END DESC LIMIT 1`,[parentRunId])).rows[0];
 if(!row)return;
 const body=typeof row.body==="string"?JSON.parse(row.body) as RuntimeTurnInput:row.body;
 if(!isDeepStrictEqual(row.prompt,row.decision.prompt))throw new TaskConflict("原执行器追问与原卡不一致。");
 return {...row,body};
}
/** A canonical product question which is no longer pending can be history.
 * This is not a resume or a source grant: pending-card admission and the
 * protected source capability remain independently checked by their owners. */
export async function productClarificationHistory(operations:RuntimeOperationsStore,runId:string,conversationId:string){
 return operations.transaction(async db=>{
  const record=(await db.query<{body:string}>("SELECT body FROM runtime_chat_messages WHERE id=$1",[runId])).rows[0];
  const actionBody=record?JSON.parse(record.body) as RuntimeTurnInput:undefined;
  if(actionBody?.serverRuntimeAction&&actionBody.conversationId===conversationId){
   const session=(await db.query<{binding:unknown}>("SELECT binding FROM runtime_action_sessions WHERE session_id=$1",[actionBody.serverRuntimeAction.binding.sessionId])).rows[0];
   const card=await readAgUiInterrupt(db,runId);
   if(session&&isDeepStrictEqual(session.binding,actionBody.serverRuntimeAction.binding)&&card&&["resolved","cancelled","unavailable"].includes(card.status))return true;
   return false;
  }
  const source=await original(db,runId);
  if(!source||source.body.conversationId!==conversationId)return false;
  const card=await readAgUiInterrupt(db,runId);
  return !!card&&card.kind!=="question-check"&&isDeepStrictEqual(card.prompt,source.decision.prompt)&&
   (card.status==="resolved"||card.status==="cancelled"||card.status==="unavailable");
 });
}
export async function bindProductClarification(operations:RuntimeOperationsStore,body:RuntimeTurnInput,resume:AgUiResume|undefined,key:unknown){
 if(!resume||resume.operation)return body;
 return operations.transaction(async db=>{
  const source=await original(db,resume.interruptId);if(!source)return body;
  if(source.body.conversationId!==body.conversationId)throw new AgUiInputError("原执行器追问不属于当前会话。",409);
  const authority=await readExecutorAuthority(db,resume.interruptId);
  if(!authority||authority.conversation_id!==body.conversationId||!equalExecutorKey(authority.access_hash,key))
   throw new AgUiInputError("原追问授权已不可核对。",409,"PRODUCT_CLARIFICATION_AUTHORITY_CONFLICT");
  if(resume.status==="resolved"){
   const state=await lockWorkspaceResearchState(db,body.conversationId);
   if(state.revision!==source.identity.authorized?.researchRevision)throw new WorkspaceResearchConflict(state);
  }
  return {...body,config:source.body.config,context:source.body.context,deepseekTools:source.body.deepseekTools,
   serverWorkspaceResearch:source.body.serverWorkspaceResearch,
   serverProductClarification:{parentRunId:resume.interruptId,invocationId:source.invocation_id,revision:"flash-structured.v1",accessHash:authority.access_hash,
    originalQuestion:source.identity.clarification?.originalQuestion??source.identity.query,question:source.decision.prompt.question}};
 });
}
/** Checked in the same transaction as claimAgUiResume and the new run INSERT. */
export async function claimProductClarification(db:PoolClient,body:RuntimeTurnInput,resume?:AgUiResume){
 const binding=body.serverProductClarification;
 if(!binding)return;
 if(!resume||resume.operation||resume.interruptId!==binding.parentRunId||body.previousTaskId!==binding.parentRunId)throw new TaskConflict("原产品追问领取身份不一致。");
 const source=await original(db,binding.parentRunId),authority=await readExecutorAuthority(db,binding.parentRunId);
 if(!source||source.body.conversationId!==body.conversationId||source.invocation_id!==binding.invocationId||
  !isDeepStrictEqual(source.body.config,body.config)||!isDeepStrictEqual(source.body.context,body.context)||
  !isDeepStrictEqual(source.body.serverWorkspaceResearch,body.serverWorkspaceResearch)||
  (source.identity.clarification?.originalQuestion??source.identity.query)!==binding.originalQuestion||source.decision.prompt.question!==binding.question||authority?.access_hash!==binding.accessHash)
  throw new TaskConflict("原产品追问、目标或权限已改变。");
 if(resume.status==="resolved"){
  const state=await lockWorkspaceResearchState(db,body.conversationId);
  if(state.revision!==source.identity.authorized?.researchRevision)throw new WorkspaceResearchConflict(state);
 }
}
