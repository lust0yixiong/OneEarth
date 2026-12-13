import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, X } from "lucide-react";
import type { ViewRef } from "../domain/research-surface";

export const kindName = {
  Chart: "图表",
  DataTable: "数据表",
  DatasetView: "数据集",
  ResourceList: "研究材料",
  EvidenceView: "依据",
  DocumentView: "文档",
  WebView: "网页",
  GeoView: "地图",
  Conversation: "对话",
};

// A preview is ephemeral. Only an explicit action changes selection or mounts a workspace result.
export function InlineObject({
  kind,
  label,
  summary,
  open,
  action = "在画布中打开",
  children,
  disabled = false,
}: {
  kind: ViewRef["kind"];
  label: string;
  summary: string;
  open: () => void;
  action?: string;
  children?: ReactNode;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null),
    tip = useRef<HTMLDivElement>(null);
  const [active, set] = useState(false);
  const id = useId();
  const dismiss = () => {
    set(false);
    ref.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!active || !ref.current || !tip.current) return;
    const el = tip.current,
      trigger = ref.current;
    const position = () => {
      const rect = trigger.getBoundingClientRect(),
        h = el.offsetHeight;
      const boundary = trigger.closest(".chat-scroll,#oe-grid")?.getBoundingClientRect();
      if (rect.bottom < (boundary?.top ?? 0) || rect.top > (boundary?.bottom ?? innerHeight)) {
        set(false);
        return;
      }
      el.style.left = Math.max(10, Math.min(innerWidth - el.offsetWidth - 10, rect.left)) + "px";
      el.style.top =
        Math.max(
          10,
          Math.min(
            innerHeight - h - 10,
            rect.bottom + h + 16 < innerHeight ? rect.bottom + 7 : rect.top - h - 7,
          ),
        ) + "px";
    };
    position();
    el.focus({ preventScroll: true });
    document.addEventListener("scroll", position, true);
    return () => document.removeEventListener("scroll", position, true);
  }, [active]);
  useEffect(() => {
    if (!active) return;
    const outside = (e: Event) => {
      if (!tip.current?.contains(e.target as Node) && !ref.current?.contains(e.target as Node)) set(false);
    };
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
      }
    };
    const hide = () => set(false);
    document.addEventListener("keydown", close, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);

    window.addEventListener("resize", hide);
    return () => {
      document.removeEventListener("keydown", close, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      window.removeEventListener("resize", hide);
    };
  }, [active]);
  return (
    <>
      <button
        type="button"
        className="oe-inline"
        data-inline={kind}
        ref={ref}
        title={kindName[kind] + " · " + summary.slice(0, 110)}
        aria-expanded={active}
        aria-controls={active ? id : undefined}
        onClick={() => set(!active)}
      >
        {label}
      </button>
      {active &&
        createPortal(
          <div
            className="oe-inline-preview"
            id={id}
            role="region"
            aria-label={kindName[kind] + "行内预览"}
            ref={tip}
            tabIndex={-1}
          >
            <button type="button" aria-label="关闭行内预览" onClick={dismiss}>
              <X size={15} />
            </button>
            <strong>{label}</strong>
            <p>{summary}</p>
            {children}
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                set(false);
                open();
              }}
            >
              {disabled ? "请先解除画布固定" : action}
              <ArrowUpRight size={14} />
            </button>
          </div>,
          ref.current?.closest("dialog") || document.body,
        )}
    </>
  );
}
