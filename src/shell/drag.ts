import { useEffect, useRef, type DragEvent } from "react";
const type = "application/x-oneearth-workspace";
type Action = () => void;
type Material = { open: Action; cite?: Action };
type LocalDrag = Material & { session: string; id: string; source: HTMLElement; origin: Element | null };
const area = ".chat-panel,#oe-stage,.main-workspace,.workbench-preview";
// The native drag carries only a random handle. Neither a URL, a file nor
// another tab's transfer can create a workspace action.
export function useWorkspaceDrag(session: string) {
  const pending = useRef<LocalDrag | null>(null);
  const target = useRef<HTMLElement | null>(null);
  function highlight(el: HTMLElement | null, label?: string) {
    if (target.current && target.current !== el) delete target.current.dataset.oeDrop;
    if (el && label) el.dataset.oeDrop = label;
    target.current = el;
  }
  function clear() {
    pending.current = null;
    highlight(null);
  }
  useEffect(() => {
    window.addEventListener("dragend", clear);
    return () => {
      window.removeEventListener("dragend", clear);
      clear();
    };
  }, [session]);
  function drag(material: Material) {
    return {
      draggable: true,
      onDragStart(e: DragEvent<HTMLElement>) {
        if (!e.currentTarget.isConnected) return;
        const id = crypto.randomUUID();
        pending.current = {
          session,
          id,
          source: e.currentTarget,
          origin: e.currentTarget.closest(area),
          ...material,
        };
        e.dataTransfer.setData(type, id);
        e.dataTransfer.effectAllowed = "copy";
      },
      onDragEnd: clear,
    };
  }
  function destination(e: DragEvent<HTMLElement>) {
    const item = pending.current;
    if (
      !item ||
      item.session !== session ||
      !item.source.isConnected ||
      !e.dataTransfer.types.includes(type) ||
      !(e.target instanceof Element)
    )
      return;
    const composer = e.target.closest<HTMLElement>("#oe-composer");
    if (composer) return item.cite ? { el: composer, label: "引用到提问", action: item.cite } : undefined;
    const el = e.target.closest<HTMLElement>(area);
    if (el && el !== item.origin) return { el, label: "在这里打开", action: item.open };
  }
  const targets = {
    onDragOverCapture(e: DragEvent<HTMLElement>) {
      const to = destination(e);
      highlight(to?.el ?? null, to?.label);
      if (!to) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDragLeaveCapture(e: DragEvent<HTMLElement>) {
      if (!target.current?.contains(e.relatedTarget instanceof Node ? e.relatedTarget : null))
        highlight(null);
    },
    onDropCapture(e: DragEvent<HTMLElement>) {
      const to = destination(e);
      const accepted = pending.current?.id === e.dataTransfer.getData(type);
      clear();
      if (!to || !accepted) return;
      e.preventDefault();
      e.stopPropagation();
      to.action();
      if (to.el.id === "oe-composer") requestAnimationFrame(() => to.el.querySelector("textarea")?.focus());
    },
  };
  return { drag, targets };
}
