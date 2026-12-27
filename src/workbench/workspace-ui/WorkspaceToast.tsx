import { useEffect, useRef, useState } from "react";
import type { DraftFeedback } from "../follow-up-draft";

const messages = { filled: "已填入追问草稿，可修改后发送", preserved: "已保留手动编辑的草稿" };
const duration = 3000;
const exitDuration = 150;

function Announcement({ kind }: { kind: DraftFeedback["kind"] }) {
  const [hovered, setHovered] = useState(false);
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  const [stage, setStage] = useState<"active" | "exit" | "gone">("active");
  const remaining = useRef(duration);

  useEffect(() => {
    const visibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, []);

  const paused = hovered || hidden;
  useEffect(() => {
    if (stage === "gone" || paused) return;
    const start = performance.now();
    const timeout = window.setTimeout(() => setStage(stage === "active" ? "exit" : "gone"),
      stage === "active" ? remaining.current : exitDuration);
    return () => {
      window.clearTimeout(timeout);
      if (stage === "active") remaining.current = Math.max(0, remaining.current - (performance.now() - start));
    };
  }, [paused, stage]);

  if (stage === "gone") return null;
  return <span className="oe-workspace-toast" data-state={stage === "exit" ? "exit" : paused ? "paused" : "visible"}
    onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(true); }}
    onPointerLeave={() => setHovered(false)}>{messages[kind]}</span>;
}

export function WorkspaceToast({ feedback }: { feedback?: DraftFeedback }) {
  return <div className="oe-workspace-toast-status" role="status" aria-atomic="true">
    {feedback && <Announcement key={feedback.proposal.runId + ":" + feedback.draftRevision} kind={feedback.kind} />}
  </div>;
}
