import {workspaceDiscoveryQuery} from "../src/domain/workspace-discovery";
import {CapabilityUnavailable, requireDiscovery, type PilotAdmissions, type PilotExecutors, type PilotPending} from "./agent-ownership-capabilities";
import {modelSafeText} from "./model-context-safety";
import type {PostgresChatMessages} from "./postgres-chat-messages";
import {assertPublicAnswerSafe} from "./public-answer-stream";
import type {ChatPreparation} from "./runtime-chat-channel";
import {validateTurnStructure} from "./runtime-input";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {TaskStore} from "./task-store";

export type PilotTool = {name:"find_materials";id:string;query:string;continuation?:string};
export type PilotExecutor = (
  input:{runId:string;body:RuntimeTurnInput;receipts:[]},
  authorize:(value:unknown)=>Promise<PilotPending>,
  signal:AbortSignal,
) => Promise<string>;

function authorizedCall(value:unknown):PilotTool {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key=>!["name","id","query","continuation"].includes(key)))
    throw Error("Pilot tool call shape is invalid");
  const {name,id,query,continuation} = value as Record<string,unknown>;
  if (name !== "find_materials" || typeof id !== "string" || !/^[A-Za-z0-9_-]{1,96}$/u.test(id) ||
      typeof query !== "string" || query.length > 500 ||
      continuation !== undefined && (typeof continuation !== "string" || Buffer.byteLength(continuation)>2048))
    throw Error("Pilot tool call identity or checkpoint is invalid");
  const clean = workspaceDiscoveryQuery(query);
  if (!clean || modelSafeText(clean) !== clean) throw Error("Pilot tool query is not public-safe");
  assertPublicAnswerSafe(clean);
  return {name,id,query:clean,...(continuation!==undefined?{continuation}:{})};
}

/** The old adapter callback is the only pilot tool admission path. A text reply
 * is never parsed as a tool and the workbench's direct submission is unused. */
export function pilotPreparation(store:TaskStore & {chat:PostgresChatMessages}, executors:PilotExecutors, admissions:PilotAdmissions) {
  return async (_id:string,input:unknown):Promise<ChatPreparation> => {
    const body = input as RuntimeTurnInput;
    const issue = await validateTurnStructure(store,body);
    if (issue) return {error:issue};
    if (body.serverWorkspaceResearch || body.serverWorkspaceResearchAction || body.previousTaskId || body.context.attachedScope?.length)
      return {error:"Pilot accepts only new unscoped synthetic Chat turns"};
    const executor = executors[body.config.executor];
    if (!executor || executor.identity.kind !== body.config.executor) return {error:"Selected executor is not registered"};

    return {kind:"foreground",async run(runId,signal) {
      let admitted: PilotPending | undefined;
      try {
        const text = await executor.run({runId,body,receipts:[]},async value=>{
          signal.throwIfAborted();
          requireDiscovery(executor);
          const call = authorizedCall(value);
          // commit resolves only after COMMIT. The runtime no longer depends on
          // this adapter returning from its turn to make the operation runnable.
          admitted = await admissions.commit({runId,conversationId:body.conversationId,turnId:body.turnId,adapter:executor.identity,call});
          return admitted;
        },signal);
        if (admitted) return {kind:"handed-off"};
        signal.throwIfAborted();
        if (typeof text !== "string" || !text.trim() || text.length > 12_000) throw Error("Pilot reply is invalid");
        return {kind:"reply",payload:{result:{message:text}}};
      } catch (error) {
        if (error instanceof CapabilityUnavailable)
          return {kind:"reply",payload:{error:error.message,code:"executor_capability_unavailable"}};
        throw error;
      }
    }};
  };
}
