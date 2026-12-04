import {EventSchema} from "@ag-ui/core/schemas";
import type {PoolClient} from "pg";
import {readResearchProgress,type ResearchProgress} from "../src/domain/native-agui-research-progress";
import {researchFocusEventName,type ResearchFocus} from "../src/domain/research-region";
import type {WorkspaceActionEffect} from "../src/domain/workspace-action-effect";
import {mergeResearchProgress,settleResearchProgress,workspaceResearchProgressPrefix,type ResearchProgressFact} from "./research-progress";

export async function writeAgUiEvent(db:PoolClient,id:string,value:unknown){
 const event=EventSchema.parse(value);
 await db.query("INSERT INTO runtime_agui_events(run_id,event) VALUES($1,$2)",[id,event]);
}

export async function writeResearchProgress(db:PoolClient,id:string,progress:ResearchProgress){
 const {rows:[run]}=await db.query<{workspace_action_effect:WorkspaceActionEffect|null;workspace_action_effects:WorkspaceActionEffect[]}>(
  "UPDATE runtime_agui_runs SET research_progress=$2 WHERE id=$1 RETURNING workspace_action_effect,workspace_action_effects",[id,progress]);
 await writeAgUiEvent(db,id,{type:"STATE_SNAPSHOT",snapshot:{oneearth:{researchProgress:progress,
  ...(run.workspace_action_effect?{workspaceEffect:run.workspace_action_effect}:{}),workspaceEffects:run.workspace_action_effects??[]}}});
}

/** The operation task lock already fences ownership and changes to its active binding.
 * Lock only the AG-UI row, as another worker can write progress for the same run. */
export async function projectAgUiOperationResearchProgress(db:PoolClient,operationId:string,fact?:ResearchProgressFact,focus?:ResearchFocus){
 if(fact&&!fact.id.startsWith(workspaceResearchProgressPrefix(operationId)))return;
 const {rows:[run]}=await db.query<{id:string;research_progress:unknown;cycle:number|null;call_order:number|null}>(`
  SELECT a.id,a.research_progress,o.body->'input'->'executorCycle' AS cycle,o.body->'input'->'executorCallOrder' AS call_order
  FROM runtime_operations o
  JOIN LATERAL (
   SELECT run_id,turn_id FROM runtime_operation_runs WHERE operation_id=o.operation_id ORDER BY ordinal DESC LIMIT 1
  ) b ON true
  JOIN runtime_agui_runs a ON a.id=b.run_id AND a.turn_id=b.turn_id AND a.thread_id::text=o.body->>'conversationId'
  WHERE o.operation_id=$1 AND NOT a.terminal FOR UPDATE OF a`,[operationId]);
 if(!run)return;
 const prior=readResearchProgress(run.research_progress,run.id);
 const progress=fact?mergeResearchProgress(prior,run.id,fact):focus?undefined:settleResearchProgress(prior,operationId);
 if(progress)await writeResearchProgress(db,run.id,progress);
 if(focus&&run.cycle===0&&run.call_order===0)
  await writeAgUiEvent(db,run.id,{type:"CUSTOM",name:researchFocusEventName,value:focus});
}
