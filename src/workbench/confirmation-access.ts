import { hasAccount } from "../domain/account-runtime";
import { readNativeInterrupt, type ChatRun } from "../domain/native-chat-client";
import type { OneEarthAgUiInterruptRecord } from "../domain/native-ag-ui";
import { acquireTaskAccess, researchRecordId } from "../domain/runtime-client";
import { readChatArchiveAccessKey } from "../domain/session-storage";

export async function confirmationAccess(run: ChatRun, signal: AbortSignal) {
  if (![run.runId, run.threadId, run.turnId].every(id => researchRecordId.test(id))) throw Error("原确认身份无效。");
  const existing = await readChatArchiveAccessKey(run.runId, true);
  const grant = !existing && hasAccount() ? await acquireTaskAccess(run.runId, signal) : undefined;
  const accessKey = existing ?? grant?.accessKey;
  if (!accessKey) throw Error("原确认缺少阅读凭据，请在原研究标签页打开。");
  return {
    accessKey,
    async read(kind?: OneEarthAgUiInterruptRecord["kind"]) {
      const read = (expected: OneEarthAgUiInterruptRecord["kind"]) =>
        readNativeInterrupt(run, signal, expected, undefined, undefined, grant);
      if (kind) return read(kind);
      // A restored navigation handle identifies the parent, not its card type.
      try { return await read("clarification"); }
      catch { signal.throwIfAborted(); return read("question-check"); }
    },
  };
}
