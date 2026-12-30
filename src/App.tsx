import { useEffect, useState, useSyncExternalStore } from "react";
import { accountKey, accountSignal } from "./domain/account-runtime";
import { loadResearchRecord, researchRecordId, type ResearchRecord } from "./domain/runtime-client";
import { Workspace } from "./workbench/Workspace";
import { activateConversation, initialConversation } from "./workbench/conversation-route";

const workspaceOpen = () => !accountSignal.aborted;

function subscribeWorkspace(callback: () => void) {
  accountSignal.addEventListener("abort", callback, { once: true });
  return () => accountSignal.removeEventListener("abort", callback);
}

export default function App() {
  const authorized = useSyncExternalStore(subscribeWorkspace, workspaceOpen);
  const [record, setRecord] = useState<ResearchRecord>();
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [conversation, setConversation] = useState(initialConversation);
  const [historyRetry, retryHistory] = useState(0);
  useEffect(() => {
    if (!authorized) return;
    const run = new URLSearchParams(location.search).get("research");
    if (!run || !researchRecordId.test(run)) { setReady(true); return; }
    const controller = new AbortController();
    setError("");
    const signal = AbortSignal.any([controller.signal, accountSignal]);
    void loadResearchRecord(run, signal, "history-link").then(value => {
      if (signal.aborted) return;
      setRecord(value); setConversation(value.conversationId); setReady(true);
    }).catch(() => { if (!signal.aborted) setError("无法读取这项研究的原档。"); });
    return () => controller.abort();
  }, [authorized, historyRetry]);
  useEffect(() => { if (authorized && ready) activateConversation(conversation); }, [authorized, ready, conversation]);
  function navigate(id: string, pop = false) {
    if (accountSignal.aborted) return;
    activateConversation(id, !pop);
    if (pop && new URLSearchParams(location.search).has("research")) {
      setReady(false); setRecord(undefined); retryHistory(n=>n+1);
    } else setRecord(undefined);
    setConversation(id);
  }
  if (!authorized) return null;
  if (!ready) return <main className="v21-loading">{error ? <><p role="alert">{error}</p><button onClick={() => retryHistory(value => value + 1)}>重试</button><a href="/">返回地球</a></> : "正在打开工作台…"}</main>;
  return <Workspace key={accountKey(conversation)} conversation={conversation} record={record} onNavigate={navigate}/>;
}
