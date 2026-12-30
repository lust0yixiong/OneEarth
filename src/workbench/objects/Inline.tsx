import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, X } from "lucide-react";
import type { InlineProps, ObjectIntent } from "./types";

type InlineShellProps = Pick<InlineProps, "label" | "open"> & {
  title: string;
  available: boolean;
  emit?: (event: Extract<ObjectIntent, { type: "preview" } | { type: "open" }>) => void;
  children: ReactNode;
};

export function InlineShell({ label, open, title, available, emit, children }: InlineShellProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const restore = useRef(false);
  const expanded = !!emit && available && open;

  function dismiss(withFocus: boolean) {
    if (!trigger.current) return;
    restore.current = withFocus;
    emit?.({ type: "preview", open: false, trigger: trigger.current });
  }

  useLayoutEffect(() => {
    if (!expanded || !trigger.current || !panel.current) return;
    const anchor = trigger.current;
    const dialog = panel.current;
    const visual = window.visualViewport;
    function position() {
      const bounds = anchor.getBoundingClientRect();
      const topEdge = visual?.offsetTop ?? 0;
      const leftEdge = visual?.offsetLeft ?? 0;
      const rightEdge = leftEdge + (visual?.width ?? window.innerWidth);
      const bottomEdge = topEdge + (visual?.height ?? window.innerHeight);
      dialog.style.maxWidth = `${Math.max(1, rightEdge - leftEdge - 20)}px`;
      const width = dialog.offsetWidth;
      const below = bottomEdge - bounds.bottom - 12;
      const above = bounds.top - topEdge - 12;
      const showBelow = below >= dialog.offsetHeight || below >= above;
      dialog.style.maxHeight = `min(340px, 50dvh, ${Math.max(44, showBelow ? below : above)}px)`;
      dialog.style.left = `${Math.min(Math.max(leftEdge + 10, bounds.left), rightEdge - width - 10)}px`;
      const top = showBelow ? bounds.bottom + 6 : bounds.top - dialog.offsetHeight - 6;
      dialog.style.top = `${Math.max(topEdge + 6, Math.min(top, bottomEdge - dialog.offsetHeight - 6))}px`;
    }
    position();
    dialog.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(position);
    resize?.observe(dialog);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    visual?.addEventListener("resize", position);
    visual?.addEventListener("scroll", position);
    return () => {
      resize?.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      visual?.removeEventListener("resize", position);
      visual?.removeEventListener("scroll", position);
    };
  }, [expanded]);

  useLayoutEffect(() => {
    if (expanded || !restore.current) return;
    restore.current = false;
    trigger.current?.focus({ preventScroll: true });
  }, [expanded]);

  useEffect(() => {
    if (!expanded || !emit) return;
    const closeOutside = (event: PointerEvent) => {
      const anchor = trigger.current;
      if (!anchor || !(event.target instanceof Node) || anchor.contains(event.target) || panel.current?.contains(event.target)) return;
      emit({ type: "preview", open: false, trigger: anchor });
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [expanded, emit]);

  if (!available || !emit) return <span>{label}</span>;
  return <span className="oe-ro-inline-host"><button ref={trigger} type="button" className="oe-ro-inline" aria-haspopup="dialog" aria-expanded={expanded}
    aria-controls={expanded ? id : undefined} onClick={event => emit({ type: "preview", open: !expanded, trigger: event.currentTarget })}
    onKeyDown={event => { if (expanded && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dismiss(true); } }}>{label}</button>
    {expanded && typeof document !== "undefined" && createPortal(<div id={id} ref={panel} className="oe-ro oe-ro-popover" role="dialog" aria-label={title}
      onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dismiss(true); }
        if (event.key === "Tab") {
          const stops = event.currentTarget.querySelectorAll('button:not([disabled]), [tabindex="0"]');
          const end = event.shiftKey ? stops[0] : stops[stops.length - 1];
          if (event.target === end) { event.preventDefault(); dismiss(true); }
        }
      }}>
      <div className="oe-ro-preview-title"><strong title={title}>{title}</strong><button type="button" className="oe-ro-icon" aria-label="关闭预览"
        onClick={() => dismiss(true)}><X aria-hidden="true" /></button></div>
      <div className="oe-ro-preview-content" tabIndex={0} role="region" aria-label="预览内容">{children}</div>
      <button type="button" className="oe-ro-control" onClick={() => {
        if (trigger.current) emit({ type: "open", from: "inline", mode: "canvas", trigger: trigger.current });
      }}><ArrowUpRight aria-hidden="true" />打开画布</button>
    </div>, document.body)}
  </span>;
}
