import type { ChatRun } from "../domain/native-chat-client";
import type { OneEarthAgUiInterruptRecord } from "../domain/native-ag-ui";
import type { ResearchRecord } from "../domain/runtime-client";

export async function submitAfterLocalSave<T>(save: () => Promise<void>, signal: AbortSignal, submit: () => Promise<T>) {
  await save();
  signal.throwIfAborted();
  return submit();
}

export async function readConfirmationArchive(child: ChatRun, signal: AbortSignal,
  load: (child: ChatRun) => Promise<{ record?: ResearchRecord }>) {
  const { record } = await load(child);
  signal.throwIfAborted();
  if (record?.id !== child.runId || record.conversationId !== child.threadId || record.turnId !== child.turnId)
    throw Error("原确认续接归档尚不可读。");
  return record;
}

export async function resolveConfirmedChild(parent: ChatRun, attempted: ChatRun, locationId: string | undefined,
  readClaim: (parent: ChatRun) => Promise<OneEarthAgUiInterruptRecord | undefined>,
  readChild: (parent: ChatRun, claim: OneEarthAgUiInterruptRecord, attempted: ChatRun, locationId?: string) => Promise<ChatRun | undefined>,
) {
  if (attempted.threadId !== parent.threadId || attempted.runId === parent.runId) return;
  const claim = await readClaim(parent);
  if (!claim || claim.id !== parent.runId || (claim.status !== "resolved" && claim.status !== "cancelled") || !claim.resumedBy ||
    claim.resumedBy === parent.runId || (locationId !== undefined && locationId !== claim.resumedBy)) return;
  const child = await readChild(parent, claim, attempted, locationId);
  if (!child || child.runId !== claim.resumedBy || child.threadId !== parent.threadId || child.turnId === parent.turnId ||
    (child.runId === attempted.runId && child.turnId !== attempted.turnId)) return;
  return { child, claim, own: child.runId === attempted.runId };
}
