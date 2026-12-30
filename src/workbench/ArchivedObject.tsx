import { useLayoutEffect, useRef, useState } from "react";
import { accountSignal } from "../domain/account-runtime";
import { ResearchObjectView } from "./objects/ResearchObjectView";
import { researchObjectKey, type ObjectAction, type ObjectSelection, type ObjectEvent, type ObjectViewState, type ResearchObject } from "./objects/types";

export function ArchivedObject({ object, onAction, onExpandedChange, onModalChange, directCanvas, onClose, initialExpanded }: {
  object: ResearchObject;
  initialExpanded?: boolean;
  onAction?: (action: ObjectAction, selection?: ObjectSelection) => (() => void) | undefined;
  onExpandedChange?: (expanded: boolean) => void;
  onModalChange?: (open: boolean) => void;
  directCanvas?: HTMLElement;
  onClose?: () => void;
}) {
  const [surface, setSurface] = useState<"compact" | "expanded" | "canvas">(directCanvas ? "canvas" : initialExpanded ? "expanded" : "compact");
  const [view, setView] = useState<ObjectViewState>();
  const [fullscreen, setFullscreen] = useState(false);
  const previous = useRef<"compact" | "expanded">("compact");
  const entry = useRef<HTMLElement | null>(directCanvas ?? null);
  const restore = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const key = researchObjectKey(object);
  const available = object.content.status === "ready" && !accountSignal.aborted;
  const shown = available ? surface : "compact";

  function focusEntry() {
    const trigger = entry.current;
    const target = trigger?.isConnected && !trigger.closest("[hidden], [inert]") ? trigger : body.current?.querySelector<HTMLElement>("header button");
    target?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    if (available) return;
    setView(undefined);
    setSurface("compact");
    setFullscreen(false);
    entry.current = null;
  }, [available]);

  const expanded = shown === "expanded" || shown === "canvas" && previous.current === "expanded";
  useLayoutEffect(() => {
    if (expanded && onExpandedChange) {
      onExpandedChange(true);
      return () => onExpandedChange(false);
    }
  }, [expanded, onExpandedChange]);

  useLayoutEffect(() => {
    if (shown === "canvas") {
      if (!dialog.current?.open) dialog.current?.showModal();
      dialog.current?.querySelector<HTMLButtonElement>("header button")?.focus();
      return;
    }
    dialog.current?.close();
    if (!restore.current) return;
    restore.current = false;
    focusEntry();
  }, [shown]);

  useLayoutEffect(() => {
    if (shown !== "canvas" || !onModalChange) return;
    onModalChange(true);
    return () => onModalChange(false);
  }, [shown, onModalChange]);

  function returnFromCanvas() {
    if (directCanvas && onClose) {
      dialog.current?.close();
      focusEntry();
      onClose();
      return;
    }
    restore.current = true;
    setFullscreen(false);
    setSurface(previous.current);
  }

  function handle(event: ObjectEvent) {
    if (researchObjectKey(event) !== key || !available || accountSignal.aborted) return;
    switch (event.type) {
      case "open":
        entry.current = event.trigger;
        if (event.mode === "canvas") previous.current = shown === "expanded" ? "expanded" : "compact";
        setSurface(event.mode);
        return;
      case "return":
        if (event.from === "canvas") returnFromCanvas();
        else { restore.current = true; setSurface("compact"); }
        return;
      case "fullscreen": if (shown === "canvas") setFullscreen(event.active); return;
      case "view-change": if (event.view.kind === object.ref.kind) setView(event.view); return;
      case "action": {
        const action = object.actions?.find(item => item.id === event.actionId && item.target === event.target);
        const navigate = action && onAction?.(action, event.selection);
        if (!navigate) return;
        if (shown === "canvas") {
          dialog.current?.close();
          focusEntry();
          setFullscreen(false);
          setSurface(previous.current);
        }
        navigate();
        return;
      }
    }
  }

  if (accountSignal.aborted) return null;
  return <div ref={body}>
    {!directCanvas && <ResearchObjectView object={object} mode={shown === "canvas" ? previous.current : shown} view={view} onEvent={handle} />}
    <dialog ref={dialog} className="v21-object-dialog" aria-label={available ? object.title : undefined} data-fullscreen={fullscreen} onCancel={event => {
      event.preventDefault();
      if (fullscreen) setFullscreen(false);
      else returnFromCanvas();
    }}>
      {shown === "canvas" && <ResearchObjectView object={object} mode="canvas" view={view} fullscreen={fullscreen} onEvent={handle} />}
    </dialog>
  </div>;
}
