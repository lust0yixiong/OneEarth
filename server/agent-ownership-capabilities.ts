import {createHash, randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {ChatModel} from "../src/domain/chat-model";
import {validWorkspaceDiscoveryKey} from "../src/domain/workspace-discovery";
import type {PilotExecutor, PilotTool} from "./agent-ownership-pilot";
import {modelExecutionContext} from "./model-execution-context";
import type {PostgresChatMessages} from "./postgres-chat-messages";
import type {OperationBinding, RuntimeOperationsStore} from "./runtime-operations";
import {TaskConflict} from "./task-store";
import {lockWorkspaceResearchState} from "./workspace-research-state";

type ExecutorKind = ChatModel["executor"];
type Support<T extends string> = {state:"available";via:T} | {state:"unavailable";reason:string};
type ExecutorCapabilities = {
  structuredTools: Support<"mcp"|"dynamic-tools"|"controlled">;
  delegateAgent: Support<"tool-to-a2a"|"native-a2a">;
  resumeWithReceipt: Support<"codex-internal-tool-output"|"claude-session-receipt-tool"|"controlled">;
  interruptLocal: Support<"codex-interrupt"|"claude-interrupt">;
  confirmRemoteCancellation: Support<"a2a-task-status">;
};
export type ExecutorIdentity = {kind:ExecutorKind;revision:string};
export type RegisteredExecutor = {identity:ExecutorIdentity;capabilities:ExecutorCapabilities;run:PilotExecutor};
export type PilotExecutors = Partial<Record<ExecutorKind,RegisteredExecutor>>;

export class CapabilityUnavailable extends Error {
  constructor(readonly capability:keyof ExecutorCapabilities) {
    super("当前执行器未提供本轮所需的能力。");
  }
}

export function requireDiscovery(executor:RegisteredExecutor) {
  const required = ["structuredTools","delegateAgent","resumeWithReceipt"] as const;
  for (const key of required) {
    if (executor.capabilities[key].state !== "available") throw new CapabilityUnavailable(key);
  }
}

type CallBinding = OperationBinding & {adapter:ExecutorIdentity;call:PilotTool};
export type PilotPending = {kind:"pending";callId:string;operationId:string;stepId:string};

/** Isolation only. The harness supplies the archive key and the original server adapter. */
export function pilotAdmissions(chat:PostgresChatMessages, operations:RuntimeOperationsStore, archiveKey:string) {
  if (!validWorkspaceDiscoveryKey(archiveKey)) throw Error("Missing the isolated archive key");
  const accessHash = createHash("sha256").update(archiveKey).digest("hex");

  async function commit({runId, conversationId, turnId, adapter, call}:CallBinding):Promise<PilotPending> {
    const executor = modelExecutionContext.getStore();
    if (executor?.role !== "foreground" || executor.taskId !== runId)
      throw new TaskConflict("工具提交必须来自原前台运行的执行器。");

    return operations.transaction(async db => {
      const {rows:[original]} = await db.query<{status:string; terminal:boolean; handoff:unknown}>(`
        SELECT m.status,a.terminal,m.handoff FROM runtime_chat_messages m JOIN runtime_agui_runs a ON a.id=m.id
        WHERE m.id=$1 AND a.thread_id=$2 AND a.turn_id=$3
          AND m.body::jsonb->>'conversationId'=a.thread_id::text AND m.body::jsonb->>'turnId'=a.turn_id::text
          AND m.body::jsonb#>>'{config,executor}'=$4
        FOR UPDATE OF m`,[runId,conversationId,turnId,adapter.kind]);
      if (!original) throw new TaskConflict("找不到工具调用所属的运行。");

      const admission = {adapter,call};
      // The original operation is also the immutable call ledger. Once a worker
      // advances its checkpoint, the first step still identifies this receipt.
      const existing = await operations.readForRunInTransaction(db,runId);
      if (existing) {
        const [first] = await operations.stepsInTransaction(db,existing.operationId);
        if (existing.kind !== "discover-materials" || existing.runId !== runId || existing.conversationId !== conversationId ||
            existing.turnId !== turnId || existing.input.accessHash !== accessHash ||
            !isDeepStrictEqual(existing.input.executorTool,admission) ||
            !isDeepStrictEqual(original.handoff,{kind:"workspace-discovery",operationId:existing.operationId}) ||
            first?.kind !== "service" || first.request.callId !== call.id)
          throw new TaskConflict("原工具调用的身份或内容不一致。");
        return {kind:"pending",callId:call.id,operationId:existing.operationId,stepId:first.stepId};
      }

      if (original.status !== "planning" || original.terminal)
        throw new TaskConflict("原前台运行已停止受理工具。");
      const state = await lockWorkspaceResearchState(db,conversationId);
      if (state.range) throw new TaskConflict("本次试验只接受未采用研究范围的会话。");
      const operationId = randomUUID(), stepId = randomUUID(), now = Date.now(), expiresAt = now + 180_000;
      await operations.createInTransaction(db,{operationId,runId,conversationId,turnId,kind:"discover-materials",
        input:{actionId:operationId,accessHash,query:call.query,researchRevision:state.revision,executorTool:admission},
        checkpoint:{phase:"discover",stepId,expiresAt},
        wait:{stepId,kind:"service",request:{capability:"discover-materials",callId:call.id},expiresAt},wakeAt:now});
      await chat.handoffWorkspaceDiscoveryInTransaction(db,runId,operationId,now);
      return {kind:"pending",callId:call.id,operationId,stepId};
    });
  }
  return {commit};
}

export type PilotAdmissions = ReturnType<typeof pilotAdmissions>;
