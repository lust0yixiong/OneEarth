import type {PoolClient} from "pg";
import {isDeepStrictEqual} from "node:util";
import {runtimeActionDigest} from "./runtime-action-admission";
import {bindRuntimeModelBudgetOwner} from "./runtime-model-budget";
import {TaskConflict} from "./task-store";
export type LegacyExecutorBudgetBinding={parentRunId:string;parentBodyDigest:string;parentResultDigest:string};
import {validChatModel} from "../src/domain/chat-model";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {Task,Payload} from "./task-store";
/** Existing persisted legacy rounds retain their handler and model. This is
 * never a fallback for a fresh unsupported executor/model combination. The
 * original handler still validates the card, snapshot, target and authorization. */
export function persistedLegacyExecutorContinuation(body:RuntimeTurnInput,parent:Pick<Task,"id"|"body"|"status">|undefined,result:Payload|undefined){
 if(!body.previousTaskId||!parent||parent.id!==body.previousTaskId||parent.status!=="complete"||!result)return;
 let original:RuntimeTurnInput;try{original=JSON.parse(parent.body);}catch{return;}
 if(original.conversationId!==body.conversationId||original.serverRuntimeAction||original.serverProductClarification||original.serverExecutorInput||!validChatModel(original.config))return;
 const kinds=(["clarificationPrompt","questionCheck","workspacePending","observationCheckResult","caseObservation","layerObservation"] as const).filter(kind=>result[kind]!==undefined);
 if(!kinds.length)return;
 return {parentRunId:parent.id,kinds,config:original.config,deepseekTools:original.deepseekTools,budget:{parentRunId:parent.id,parentBodyDigest:runtimeActionDigest(parent.body),parentResultDigest:runtimeActionDigest(result)}};
}

/** Runs after the original card claim and child registration, in their transaction. */
export async function admitLegacyExecutorBudget(db:PoolClient,id:string,body:RuntimeTurnInput,budget:LegacyExecutorBudgetBinding,threadId:string|undefined){
 if(threadId!==body.conversationId||budget.parentRunId!==body.previousTaskId)throw new TaskConflict("旧轮预算没有同一会话的原父轮。");
 const parent=(await db.query<{id:string;body:string;status:Task["status"];terminal:{result?:Payload}}>("SELECT id,body,status,terminal FROM runtime_chat_messages WHERE id=$1 FOR SHARE",[budget.parentRunId])).rows[0];
 if((await db.query("SELECT 1 FROM runtime_executor_run_authority WHERE run_id=$1",[budget.parentRunId])).rowCount)throw new TaskConflict("受保护的原执行器卡片不能降级为旧轮预算续接。");
 const legacy=persistedLegacyExecutorContinuation(body,parent,parent?.terminal?.result);
 if(!legacy||!isDeepStrictEqual(legacy.config,body.config)||legacy.budget.parentBodyDigest!==budget.parentBodyDigest||legacy.budget.parentResultDigest!==budget.parentResultDigest)throw new TaskConflict("旧轮原模型、卡片或冻结来源在受理前已改变。");
 const owner=(await db.query<{owner_id:string}>("SELECT owner_id FROM runtime_model_budget_owners WHERE execution_task_id=$1",[legacy.parentRunId])).rows[0]?.owner_id??legacy.parentRunId;
 await bindRuntimeModelBudgetOwner(db,id,owner);
}
