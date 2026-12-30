import { randomId } from "../domain/id";
import { getSession, setSession } from "./study-storage";

// Navigation entries identify a local view. They are never credentials for recovering a run.
const activeKey = "v21/conversation";
const continuedKey = "v21/continue";
const routeKey = "v21/navigation";
export const isConversation = (value: unknown): value is string => typeof value === "string" &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

type Entry = { owner: string; id: string; index: number };
export function routeEntry(state: unknown): Entry | undefined {
  const entry = (state as { studyEntry?: Entry } | null)?.studyEntry;
  if (!entry || entry.owner !== getSession(routeKey) || !isConversation(entry.owner) ||
    !isConversation(entry.id) || !Number.isSafeInteger(entry.index) || entry.index < 0) return;
  return entry;
}
export function initialConversation() {
  const entry = routeEntry(history.state);
  const saved = getSession(activeKey);
  return entry?.id ?? (isConversation(saved) ? saved : randomId());
}
export function resumeId(current: string) {
  const value = getSession(continuedKey);
  return isConversation(value) && value !== current ? value : undefined;
}
export function rememberConversation(current: string) {
  if (isConversation(current)) setSession(continuedKey, current);
}
export function activateConversation(id: string, push = false) {
  if (!isConversation(id)) throw new Error("研究记录编号无效");
  const existing = routeEntry(history.state);
  const owner = existing?.owner ?? randomId();
  setSession(routeKey, owner);
  const studyEntry: Entry = { owner, id, index: (existing?.index ?? 0) + Number(push) };
  if (push) {
    const url = new URL(location.href);
    for (const key of ["research", "cell", "q"]) url.searchParams.delete(key);
    url.hash = "";
    history.pushState({ studyEntry }, "", url);
  } else history.replaceState({ ...history.state, studyEntry }, "");
  setSession(activeKey, id);
  return studyEntry;
}
